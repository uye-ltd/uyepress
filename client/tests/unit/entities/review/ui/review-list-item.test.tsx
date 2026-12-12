import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ReviewListItem } from '@/entities/review';

const record = { artist: 'Lustmord', album: 'Heresy', year: 1990, label: 'Cold Meat' };

describe('ReviewListItem', () => {
  it('shows the record under its tab and selects it on a plain click', async () => {
    const onSelect = vi.fn();
    render(
      <ReviewListItem
        record={record}
        tab="Published"
        href="/reviews/r1"
        active
        thumbnail={null}
        onSelect={onSelect}
      />,
    );

    const link = screen.getByRole('link', {
      name: /Published.*Lustmord.*Heresy, 1990.*\(Cold Meat\)/s,
    });
    expect(link).toHaveAttribute('aria-current', 'page');
    await userEvent.click(link);

    expect(onSelect).toHaveBeenCalledOnce();
  });

  it('leaves modified clicks to the browser', () => {
    const onSelect = vi.fn();
    render(
      <ReviewListItem
        record={record}
        tab="10 Dec 2026"
        href="#r1"
        active={false}
        thumbnail={null}
        onSelect={onSelect}
      />,
    );

    fireEvent.click(screen.getByRole('link'), { metaKey: true });

    expect(onSelect).not.toHaveBeenCalled();
  });

  it('shows lookup progress and failures', () => {
    const { rerender } = render(
      <ReviewListItem
        record={record}
        tab="Draft"
        lookupStatus="running"
        href="#"
        active={false}
        thumbnail={null}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Looking up');

    rerender(
      <ReviewListItem
        record={record}
        tab="Missed"
        lookupStatus="failed"
        href="#"
        active={false}
        thumbnail={null}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole('img', { name: 'Lookup failed' })).toBeVisible();
    expect(screen.getByText('Missed')).toBeVisible();
  });
});
