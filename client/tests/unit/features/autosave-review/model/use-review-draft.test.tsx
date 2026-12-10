import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { reviewKeys } from '@/entities/review';
import type { Review, ReviewBody } from '@/entities/review';
import { useReviewDraft } from '@/features/autosave-review';
import { useDraftStore } from '@/features/autosave-review/model/draft-store';
import { SaveStatus } from '@/features/autosave-review/ui/save-status';
import { NetworkError } from '@/shared/api';
import { renderWithProviders } from '@tests/support';
import { createFakeReviewRepository, makeReview } from '@tests/support/review';

const doc = (text: string): ReviewBody => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const first = makeReview({ id: 'r1' });
const second = makeReview({ id: 'r2', artist_query: 'Lustmord' });

function Probe({ review }: { readonly review: Review }): ReactNode {
  const draft = useReviewDraft(review);
  const [flushed, setFlushed] = useState('');
  const text = draft.body?.content?.[0]?.content?.[0]?.text ?? '';
  return (
    <div>
      <p data-testid="body" data-key={draft.bodyKey}>
        {text}
      </p>
      <p data-testid="artist">{draft.tech.artist}</p>
      <p data-testid="mode">{draft.postMode}</p>
      <p>{flushed}</p>
      <button
        type="button"
        onClick={() => {
          void draft.flush().then((ready) => {
            setFlushed(ready ? 'Ready to send' : 'Save required');
          });
        }}
      >
        Save before sending
      </button>
      <SaveStatus status={draft.status} error={draft.error} onRetry={draft.retry} />
      <button
        type="button"
        onClick={() => {
          draft.setBody(doc(`${text}a`));
        }}
      >
        type
      </button>
      <button
        type="button"
        onClick={() => {
          draft.setTech({ ...draft.tech, artist: 'Edited' });
        }}
      >
        tech
      </button>
      <button
        type="button"
        onClick={() => {
          draft.updateTech((tech) => ({ ...tech, tags: ['drone'] }));
        }}
      >
        tag
      </button>
      <button
        type="button"
        onClick={() => {
          draft.setPostMode('text');
        }}
      >
        mode
      </button>
    </div>
  );
}

function setup(delayMs = 30) {
  const repository = createFakeReviewRepository([first, second]);
  const update = vi.spyOn(repository, 'update');
  const view = renderWithProviders(<Probe review={first} />, {
    reviewRepository: repository,
    delayMs,
  });
  return { repository, update, ...view };
}

describe('useReviewDraft', () => {
  it('flushes without waiting for the debounce and reports a failed save', async () => {
    const { update } = setup(60_000);
    update.mockRejectedValueOnce(new Error('offline'));
    await userEvent.click(screen.getByRole('button', { name: 'type' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save before sending' }));
    expect(await screen.findByText('Save required')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Save before sending' }));
    expect(await screen.findByText('Ready to send')).toBeVisible();
    expect(update).toHaveBeenLastCalledWith('r1', { body: doc('a') }, { keepalive: false });
  });

  it('debounces edits into one save and reports the state', async () => {
    // Long enough that three clicks always land inside one debounce window.
    const { update, queryClient } = setup(400);

    await userEvent.click(screen.getByRole('button', { name: 'type' }));
    await userEvent.click(screen.getByRole('button', { name: 'type' }));
    await userEvent.click(screen.getByRole('button', { name: 'type' }));

    expect(screen.getByRole('status')).toHaveTextContent('Saving…');
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Saved');
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith('r1', { body: doc('aaa') }, { keepalive: false });
    expect(screen.getByTestId('body')).toHaveTextContent('aaa');
    expect(queryClient.getQueryData<Review>(reviewKeys.detail('r1'))?.body).toEqual(doc('aaa'));
  });

  it('saves pending edits at once when another review opens, and keeps them on return', async () => {
    const { update, rerender } = setup(60_000);

    await userEvent.click(screen.getByRole('button', { name: 'type' }));
    rerender(<Probe review={second} />);

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith('r1', { body: doc('a') }, { keepalive: false });
    });
    expect(screen.getByTestId('body')).toHaveTextContent('');

    // The stale server copy of r1 must not replace the local draft.
    rerender(<Probe review={first} />);
    expect(screen.getByTestId('body')).toHaveTextContent('a');
  });

  it('keeps edits made while a save is in flight and saves them next', async () => {
    const { repository, update } = setup(10);
    let release: () => void = () => undefined;
    update.mockImplementationOnce(async (id, patch) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return repository.update(id, patch);
    });

    await userEvent.click(screen.getByRole('button', { name: 'type' }));
    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });
    await userEvent.click(screen.getByRole('button', { name: 'tech' }));
    act(() => {
      release();
    });

    await waitFor(() => {
      // The first edit's delayed call reaches the repository through the spy as well.
      expect(update).toHaveBeenCalledTimes(3);
    });
    expect(update.mock.calls[2]?.[1]).toMatchObject({ tech: { artist: 'Edited' } });
    expect(screen.getByTestId('body')).toHaveTextContent('a');
    expect(screen.getByTestId('artist')).toHaveTextContent('Edited');
  });

  it('takes fields the server changed during a save, and keeps the editor', async () => {
    const { update } = setup(10);
    const key = screen.getByTestId('body').dataset['key'];
    update.mockImplementationOnce((_id, patch) =>
      Promise.resolve({
        ...first,
        ...patch,
        tech: { ...first.tech, artist: 'Looked up' },
        updated_at: '2026-01-01T00:00:01.000Z',
      }),
    );

    await userEvent.click(screen.getByRole('button', { name: 'type' }));
    await waitFor(() => {
      expect(screen.getByTestId('artist')).toHaveTextContent('Looked up');
    });
    expect(screen.getByTestId('body').dataset['key']).toBe(key);

    // The next edit of the tech part starts from the values of the server.
    await userEvent.click(screen.getByRole('button', { name: 'tag' }));
    await waitFor(() => {
      expect(update).toHaveBeenLastCalledWith(
        'r1',
        { tech: { ...first.tech, artist: 'Looked up', tags: ['drone'] } },
        { keepalive: false },
      );
    });
  });

  it('shows a failed save and retries it', async () => {
    const { update } = setup(10);
    update.mockRejectedValueOnce(new Error('offline'));

    await userEvent.click(screen.getByRole('button', { name: 'tag' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Saved');
    });
    expect(update).toHaveBeenLastCalledWith(
      'r1',
      expect.objectContaining({ tech: expect.objectContaining({ tags: ['drone'] }) }),
      { keepalive: false },
    );
  });

  it('saves the post mode without waiting', async () => {
    const { update } = setup(60_000);

    await userEvent.click(screen.getByRole('button', { name: 'mode' }));

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith('r1', { post_mode: 'text' }, { keepalive: false });
    });
    expect(screen.getByTestId('mode')).toHaveTextContent('text');
  });

  it('loads newer server data only when nothing local is pending', async () => {
    const { rerender } = setup(60_000);
    const key = screen.getByTestId('body').dataset['key'];

    rerender(
      <Probe review={{ ...first, body: doc('server'), updated_at: '2026-02-01T00:00:00.000Z' }} />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('body')).toHaveTextContent('server');
    });
    expect(screen.getByTestId('body').dataset['key']).not.toBe(key);

    await userEvent.click(screen.getByRole('button', { name: 'type' }));
    rerender(
      <Probe review={{ ...first, body: doc('newer'), updated_at: '2026-03-01T00:00:00.000Z' }} />,
    );
    expect(screen.getByTestId('body')).toHaveTextContent('servera');
  });

  it('does not reload the body when only other fields changed on the server', async () => {
    const { rerender } = setup();
    const key = screen.getByTestId('body').dataset['key'];

    rerender(
      <Probe
        review={{
          ...first,
          tech: { ...first.tech, artist: 'Looked up' },
          updated_at: '2026-02-01T00:00:00.000Z',
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('artist')).toHaveTextContent('Looked up');
    });
    expect(screen.getByTestId('body').dataset['key']).toBe(key);
  });

  it('sends pending edits as keepalive requests when the page is hidden', async () => {
    const { update } = setup(60_000);
    await userEvent.click(screen.getByRole('button', { name: 'type' }));
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');

    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith('r1', { body: doc('a') }, { keepalive: true });
    });
    visibility.mockRestore();
  });

  it('warns before closing the page only while an edit is not saved', async () => {
    const { update } = setup(60_000);
    const close = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(close()).toBe(false);

    await userEvent.click(screen.getByRole('button', { name: 'type' }));
    act(() => {
      expect(close()).toBe(true);
    });
    expect(update).toHaveBeenCalledWith('r1', { body: doc('a') }, { keepalive: true });

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Saved');
    });
    expect(close()).toBe(false);
  });

  it('retries a failed save when the connection returns', async () => {
    const { update } = setup(10);
    update.mockRejectedValueOnce(new NetworkError(new TypeError('Failed to fetch')));
    await userEvent.click(screen.getByRole('button', { name: 'type' }));
    await screen.findByRole('alert');

    window.dispatchEvent(new Event('online'));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Saved');
    });
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('saves pending edits when the workspace unmounts', async () => {
    const { update, unmount } = setup(60_000);
    await userEvent.click(screen.getByRole('button', { name: 'type' }));

    unmount();

    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
    });
    expect(useDraftStore.getState().drafts['r1']?.status).not.toBe('error');
  });
});
