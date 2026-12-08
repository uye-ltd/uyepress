import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Toolbar, ToolbarButton, ToolbarSeparator, TooltipProvider } from '@/shared/ui';

describe('Toolbar', () => {
  it('runs actions and shows the shortcut in a tooltip', async () => {
    const onClick = vi.fn();
    render(
      <TooltipProvider>
        <Toolbar label="Formatting">
          <ToolbarButton label="Bold" shortcut="⌘B" pressed={false} onClick={onClick}>
            B
          </ToolbarButton>
          <ToolbarSeparator />
          <ToolbarButton label="Undo" onClick={vi.fn()}>
            ↶
          </ToolbarButton>
        </Toolbar>
      </TooltipProvider>,
    );

    await userEvent.hover(screen.getByRole('button', { name: 'Bold' }));
    expect(await screen.findByText('Bold (⌘B)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Bold' }));

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Undo' })).not.toHaveAttribute('aria-pressed');
  });
});
