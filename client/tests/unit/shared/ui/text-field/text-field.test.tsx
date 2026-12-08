import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TextField } from '@/shared/ui';

describe('TextField', () => {
  it('reports typing and shows description and error', async () => {
    const onChange = vi.fn();
    render(
      <TextField
        label="Artist"
        name="artist"
        value=""
        onChange={onChange}
        description="As on the cover"
        error="Required"
        labelAction={<button type="button">Reset</button>}
      />,
    );

    const input = screen.getByRole('textbox', { name: 'Artist' });
    await userEvent.type(input, 'x');

    expect(onChange).toHaveBeenCalledWith('x');
    expect(input).toHaveAccessibleDescription(/As on the cover/);
    expect(screen.getByText('Required')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeVisible();
  });

  it('can hide its label visually', () => {
    render(<TextField label="Search" type="search" value="" onChange={vi.fn()} hideLabel />);

    expect(screen.getByRole('searchbox', { name: 'Search' })).toBeVisible();
  });
});
