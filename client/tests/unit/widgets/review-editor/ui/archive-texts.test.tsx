import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { Review } from '@/entities/review';
import { ArchiveTexts } from '@/widgets/review-editor/ui/archive-texts';
import { makeReview } from '@tests/support/review';

type Archive = NonNullable<Review['archive']>;

const archive: Archive = {
  release_key: 'archive-key',
  published_at: '2017-01-01T21:00:00Z',
  date_source: 'post',
  date_reason: null,
  vk_url: 'https://vk.com/wall-109302706_1',
  posts: [
    {
      vk_id: '-109302706_1',
      url: 'https://vk.com/wall-109302706_1',
      published_at: '2016-11-25T21:00:00Z',
      signature: 'Игорь',
      body: null,
      text: 'Admin archive text',
      entities: [],
    },
  ],
};

describe('ArchiveTexts', () => {
  it('shows the historical date, the source link, and the text', () => {
    render(<ArchiveTexts review={makeReview({ status: 'archive', archive })} />);

    expect(screen.getByText(/Historical date: 2 January 2017/)).toBeVisible();
    expect(screen.getAllByRole('link', { name: 'Open in VK ↗' })[0]).toHaveAttribute(
      'href',
      'https://vk.com/wall-109302706_1',
    );
    expect(screen.getByText('Admin archive text')).toBeVisible();
    expect(screen.getByText(/26 November 2016/)).toBeVisible();
    expect(screen.getByText(/· Игорь/)).toBeVisible();
  });

  it('explains a card without source texts', () => {
    render(
      <ArchiveTexts
        review={makeReview({ status: 'archive', archive: { ...archive, posts: [], vk_url: null } })}
      />,
    );

    expect(screen.getByText(/This card has no source text/)).toBeVisible();
  });
});
