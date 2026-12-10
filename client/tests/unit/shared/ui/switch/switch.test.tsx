import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Switch } from '@/shared/ui';

describe('Switch', () => {
  it('toggles', async () => {
    const onCheckedChange = vi.fn();
    render(<Switch label="Show link" checked onCheckedChange={onCheckedChange} />);

    await userEvent.click(screen.getByRole('switch', { name: 'Show link' }));

    expect(onCheckedChange).toHaveBeenCalledWith(false);
  });
});
