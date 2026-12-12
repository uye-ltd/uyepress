import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PostLengthCounter } from '@/entities/review';

describe('PostLengthCounter', () => {
  it.each([
    [900, 'ok', 'Post length 900 of 1024 characters'],
    [922, 'near', 'Post length 922 of 1024 characters, near the limit'],
    [1024, 'near', 'Post length 1024 of 1024 characters, near the limit'],
    [1025, 'over', 'Post length 1025 of 1024 characters, over the limit'],
  ])('shows %i characters as %s', (length, state, label) => {
    render(<PostLengthCounter length={length} limit={1024} />);

    const counter = screen.getByLabelText(label);
    expect(counter).toHaveTextContent(`${String(length)} / 1024`);
    expect(counter).toHaveAttribute('data-state', state);
    expect(counter).toHaveAttribute('aria-busy', 'false');
  });

  it('marks a counter that is about to change', () => {
    render(<PostLengthCounter length={1} limit={4096} stale />);

    expect(screen.getByLabelText(/Post length 1 of 4096/)).toHaveAttribute('aria-busy', 'true');
  });
});
