import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Checkbox } from '@/shared/ui';

describe('Checkbox', () => {
  it('is a labelled checkbox that reports changes', async () => {
    const onCheckedChange = vi.fn();
    render(<Checkbox label="Use this cover" checked={false} onCheckedChange={onCheckedChange} />);

    await userEvent.click(screen.getByRole('checkbox', { name: 'Use this cover' }));

    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('shows its state and ignores clicks when disabled', async () => {
    const onCheckedChange = vi.fn();
    render(
      <Checkbox
        look="highlight"
        label="Use this cover"
        checked
        disabled
        onCheckedChange={onCheckedChange}
      />,
    );

    const box = screen.getByRole('checkbox', { name: 'Use this cover' });
    await userEvent.click(box);

    expect(box).toBeChecked();
    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});
