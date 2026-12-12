import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { SegmentedControl } from '@/shared/ui';

describe('SegmentedControl', () => {
  it('keeps exactly one option pressed', async () => {
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        label="Mode"
        value="a"
        onValueChange={onValueChange}
        options={[
          { value: 'a', label: 'A', description: 'First' },
          { value: 'b', label: 'B' },
        ]}
      />,
    );

    expect(screen.getByRole('group', { name: 'Mode' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'A' }));
    expect(onValueChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'B' }));
    expect(onValueChange).toHaveBeenCalledWith('b');
  });
});
