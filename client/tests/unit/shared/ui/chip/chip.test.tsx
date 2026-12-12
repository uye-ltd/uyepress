import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Chip, ChipButton } from '@/shared/ui';

describe('Chip', () => {
  it('removes itself through its button', async () => {
    const onRemove = vi.fn();
    render(<Chip onRemove={onRemove}>#drone</Chip>);

    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('starts editing through its text', async () => {
    const onEdit = vi.fn();
    render(
      <Chip editLabel="Edit #drone" onEdit={onEdit}>
        #drone
      </Chip>,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Edit #drone' }));

    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('renders a clickable chip', async () => {
    const onClick = vi.fn();
    render(<ChipButton onClick={onClick}>+ #drone</ChipButton>);

    await userEvent.click(screen.getByRole('button', { name: '+ #drone' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('keeps a selectable chip clickable, keyboard-operable, and inert when disabled', async () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <ChipButton selectable onClick={onClick}>
        drone
      </ChipButton>,
    );
    const chip = screen.getByRole('button', { name: 'drone' });
    expect(chip.tagName).toBe('SPAN');

    await userEvent.click(chip);
    chip.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(3);

    rerender(
      <ChipButton selectable disabled onClick={onClick}>
        drone
      </ChipButton>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'drone' }));
    expect(screen.getByRole('button', { name: 'drone' })).toHaveAttribute('aria-disabled', 'true');
    expect(onClick).toHaveBeenCalledTimes(3);
  });
});
