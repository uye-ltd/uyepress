import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ToggleGrid } from '@/shared/ui';

const options = [
  { value: 'a', label: 'First', count: 3 },
  { value: 'b', label: 'Second', count: 0 },
  { value: 'c', label: 'Third' },
] as const;

describe('ToggleGrid', () => {
  it('shows the counts and which options are pressed', () => {
    render(
      <ToggleGrid label="Letters" values={['a']} options={options} onValuesChange={vi.fn()} />,
    );

    expect(screen.getByRole('group', { name: 'Letters' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'First 3', pressed: true })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Second 0', pressed: false })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Third', pressed: false })).toBeVisible();
  });

  it('adds and removes values, keeping the order of the options', async () => {
    const onValuesChange = vi.fn();
    render(
      <ToggleGrid
        label="Letters"
        values={['b', 'c']}
        options={options}
        onValuesChange={onValuesChange}
      />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'First 3' }));
    expect(onValuesChange).toHaveBeenLastCalledWith(['a', 'b', 'c']);
    await userEvent.click(screen.getByRole('button', { name: 'Third' }));
    expect(onValuesChange).toHaveBeenLastCalledWith(['b']);
  });
});
