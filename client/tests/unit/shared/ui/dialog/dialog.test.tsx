import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Dialog } from '@/shared/ui';

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger="Open"
      title="Settings"
      description="Change things"
    >
      <p>Body</p>
    </Dialog>
  );
}

describe('Dialog', () => {
  it('opens from its trigger and closes with Escape', async () => {
    render(<Harness />);

    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    expect(dialog).toHaveAccessibleDescription('Change things');
    expect(dialog).toHaveTextContent('Body');

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('fills the screen with its title hidden and closes with Escape', async () => {
    const onOpenChange = vi.fn();
    render(
      <Dialog open onOpenChange={onOpenChange} title="Covers" size="fullscreen">
        <button type="button">Inside</button>
      </Dialog>,
    );

    expect(await screen.findByRole('dialog', { name: 'Covers' })).toHaveAttribute(
      'data-size',
      'fullscreen',
    );
    await userEvent.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
