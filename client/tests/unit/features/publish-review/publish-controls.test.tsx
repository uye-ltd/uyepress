import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { PublishError } from '@/entities/review';
import type { RenderedPost, Review } from '@/entities/review';
import { PublishControls } from '@/features/publish-review';
import { createFakeChannelRepository } from '@tests/support/channel';
import { renderWithProviders } from '@tests/support/providers';
import { createFakeReviewRepository, makePublication, makeReview } from '@tests/support/review';

const reviewId = makeReview().id;

const post: RenderedPost = {
  text: 'Dark ambient',
  entities: [],
  length: 12,
  limit: 1024,
  mode: 'caption',
  problems: [],
};

async function setup(
  review: Review = makeReview(),
  rendered: RenderedPost | null = post,
  withChannels = true,
) {
  localStorage.clear();
  const channelRepository = createFakeChannelRepository();
  if (withChannels) {
    await channelRepository.create({ title: 'Main', chat_id: '@uyepress', is_test: false });
    await channelRepository.create({ title: 'Tests', chat_id: '@uyepress_test', is_test: true });
  }
  const reviewRepository = createFakeReviewRepository([review]);
  const actions = {
    publish: vi.spyOn(reviewRepository, 'publish').mockResolvedValue(review),
    schedule: vi.spyOn(reviewRepository, 'schedule').mockResolvedValue(review),
    unschedule: vi.spyOn(reviewRepository, 'unschedule').mockResolvedValue(review),
    update: vi.spyOn(reviewRepository, 'updatePost').mockResolvedValue(review),
    testSend: vi.spyOn(reviewRepository, 'testSend').mockResolvedValue(makePublication()),
  };
  const saveDraft = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
  renderWithProviders(
    <PublishControls
      review={review}
      post={rendered ?? undefined}
      saveDraft={saveDraft}
      hasPendingEdits={false}
    />,
    { channelRepository, reviewRepository },
  );
  return { ...actions, saveDraft, user: userEvent.setup() };
}

describe('PublishControls', () => {
  it('saves before publishing silently', async () => {
    const { user, saveDraft, publish } = await setup();
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Publish the post' }));
    await user.click(await dialog.findByRole('switch', { name: 'Send silently' }));
    await user.click(dialog.getByRole('button', { name: 'Publish now' }));
    await waitFor(() => {
      expect(publish).toHaveBeenCalledWith(reviewId, { channelId: 'channel-new-1', silent: true });
    });
    expect(saveDraft).toHaveBeenCalledBefore(publish);
  });

  it('does not send a test if saving fails and retries to the test channel', async () => {
    const { user, saveDraft, testSend } = await setup();
    saveDraft.mockResolvedValueOnce(false);
    await user.click(screen.getByRole('button', { name: 'Test send' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Send a test post' }));
    const send = await dialog.findByRole('button', { name: 'Send test' });
    await user.click(send);
    expect(await dialog.findByText(/Nothing was sent/)).toBeVisible();
    expect(testSend).not.toHaveBeenCalled();
    await user.click(send);
    await waitFor(() => {
      expect(testSend).toHaveBeenCalledWith(reviewId, 'channel-new-2');
    });
  });

  it('schedules a future time', async () => {
    const { user, schedule } = await setup();
    await user.click(screen.getByRole('button', { name: 'Schedule' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Schedule the post' }));
    await user.click(await dialog.findByRole('button', { name: 'Schedule' }));
    await waitFor(() => {
      expect(schedule).toHaveBeenCalledWith(reviewId, {
        channelId: 'channel-new-1',
        silent: false,
        at: expect.stringMatching(/Z$/),
      });
    });
  });

  it('shows why rendering blocks sending', async () => {
    await setup(makeReview(), {
      ...post,
      problems: [{ code: 'empty_body', message: 'Write a review.' }],
    });
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
    expect(screen.getByText(/^Fix first:/)).toBeVisible();
  });

  it('publishes a missed post using the saved channel and reports rejection', async () => {
    const { user, publish } = await setup(
      makeReview({
        status: 'missed',
        publication: makePublication({ error: 'The server was asleep', silent: true }),
      }),
    );
    publish.mockRejectedValueOnce(new PublishError('not_configured', 'Missing token'));
    expect(screen.getByText('The server was asleep')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Publish now' }));
    expect(await screen.findByRole('alertdialog', { hidden: true })).toHaveTextContent(
      'UYEPRESS_TELEGRAM__BOT_TOKEN',
    );
    expect(publish).toHaveBeenCalledWith(reviewId, { channelId: 'channel-1', silent: true });
  });

  it('cancels a scheduled publication', async () => {
    const { user, unschedule } = await setup(
      makeReview({
        status: 'scheduled',
        publication: makePublication({ scheduled_at: '2030-01-01T10:00:00Z' }),
      }),
    );
    expect(screen.getByText(/^Scheduled for/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Cancel schedule' }));
    await waitFor(() => {
      expect(unschedule).toHaveBeenCalledWith(reviewId);
    });
  });

  it('waits for the preview and keeps an unchanged post disabled', async () => {
    await setup(makeReview({ status: 'published', publication: makePublication() }), null);
    expect(screen.queryByText(/Waiting for the post preview/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Test send' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Update post' })).toBeDisabled();
  });

  it('explains why the publish dialog has no channels and can cancel', async () => {
    const { user } = await setup(makeReview(), post, false);
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Publish the post' }));
    expect(await dialog.findByText(/No channels yet/)).toBeVisible();
    expect(dialog.getByRole('button', { name: 'Publish now' })).toBeDisabled();
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('lets a missed post with no channel choose a new destination', async () => {
    const { user } = await setup(
      makeReview({
        status: 'missed',
        publication: makePublication({
          channel_id: null,
          channel_title: null,
        }),
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Publish now' }));
    expect(await screen.findByRole('dialog', { name: 'Publish the post' })).toBeVisible();
  });

  it('reschedules a silent post with the saved channel as the default', async () => {
    const { user, schedule } = await setup(
      makeReview({
        status: 'scheduled',
        publication: makePublication({
          scheduled_at: '2050-06-01T10:00:00Z',
          channel_id: 'channel-new-2',
          silent: true,
        }),
      }),
    );
    expect(screen.getByText(/silently/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Reschedule' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Schedule the post' }));
    await user.click(await dialog.findByRole('button', { name: 'Schedule' }));
    await waitFor(() => {
      expect(schedule).toHaveBeenCalledWith(reviewId, {
        channelId: 'channel-new-2',
        silent: true,
        at: '2050-06-01T10:00:00.000Z',
      });
    });
  });

  it('updates a published post after an edit', async () => {
    const { user, update } = await setup(
      makeReview({
        status: 'published',
        updated_at: '2026-03-01T12:00:00Z',
        publication: makePublication({
          published_at: '2026-03-01T10:00:00Z',
          message_url: 'https://t.me/uyepress/42',
        }),
      }),
    );
    expect(screen.getByRole('link', { name: 'View the post' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Update post' }));
    await waitFor(() => {
      expect(update).toHaveBeenCalledWith(reviewId);
    });
  });
});

describe('PublishControls while a send runs', () => {
  it('keeps the dialog open, with Cancel disabled, until a failure is shown', async () => {
    const { user, testSend } = await setup();
    let reject: (error: Error) => void = () => undefined;
    testSend.mockReturnValueOnce(
      new Promise((_resolve, rejectFn: (error: Error) => void) => {
        reject = rejectFn;
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Test send' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Send a test post' }));
    await user.click(await dialog.findByRole('button', { name: 'Send test' }));
    await waitFor(() => {
      expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    });
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Send a test post' })).toBeVisible();
    reject(new Error('boom'));
    expect(await dialog.findByText(/Could not send the test|boom|went wrong/i)).toBeVisible();
    expect(screen.getByRole('dialog', { name: 'Send a test post' })).toBeVisible();
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });
});
