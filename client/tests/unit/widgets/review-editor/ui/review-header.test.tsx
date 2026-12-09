import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ReviewHeader } from '@/widgets/review-editor/ui/review-header';
import { makeReview, makeTech } from '@tests/support/review';

describe('ReviewHeader', () => {
  it('names the page after the live record and renders the slots', () => {
    render(
      <ReviewHeader
        review={makeReview()}
        tech={makeTech({ year: 1988, label: 'New Weave' })}
        titleId="title"
        cover={<div>Cover slot</div>}
      >
        <p>Status row</p>
      </ReviewHeader>,
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'Daniel Crommie Animosity, 1988 (New Weave)' }),
    ).toBeVisible();
    expect(screen.getByText('Cover slot')).toBeVisible();
    expect(screen.getByText('Status row')).toBeVisible();
  });
});
