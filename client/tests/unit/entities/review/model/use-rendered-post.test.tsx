import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ReviewRepositoryProvider, useRenderedPost } from '@/entities/review';
import type { PostDraft } from '@/entities/review';
import { createQueryWrapper, createTestQueryClient } from '@tests/support';
import { createFakeReviewRepository, makeTech } from '@tests/support/review';

const draft = (text: string): PostDraft => ({
  body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
  tech: makeTech({ artist: '', title: '' }),
  post_mode: 'caption',
  cover_id: null,
});

describe('useRenderedPost', () => {
  it('renders once edits pause and keeps the last post meanwhile', async () => {
    const repository = createFakeReviewRepository();
    const render = vi.spyOn(repository, 'render');
    const QueryWrapper = createQueryWrapper(createTestQueryClient());
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryWrapper>
        <ReviewRepositoryProvider value={repository}>{children}</ReviewRepositoryProvider>
      </QueryWrapper>
    );
    const { result, rerender } = renderHook(({ value }) => useRenderedPost(value, 30), {
      wrapper,
      initialProps: { value: draft('a') },
    });

    await waitFor(() => {
      expect(result.current.post?.text).toBe('a');
    });
    rerender({ value: draft('ab') });
    rerender({ value: draft('abc') });
    expect(result.current).toMatchObject({ stale: true, post: { text: 'a' } });

    await waitFor(() => {
      expect(result.current.post?.text).toBe('abc');
    });
    await act(() => Promise.resolve());
    expect(result.current.stale).toBe(false);
    expect(render.mock.calls.map(([value]) => JSON.stringify(value.body))).not.toContain(
      JSON.stringify(draft('ab').body),
    );
  });
});
