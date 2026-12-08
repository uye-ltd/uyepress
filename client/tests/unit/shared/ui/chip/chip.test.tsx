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

  it('renders a clickable chip', async () => {
    const onClick = vi.fn();
    render(<ChipButton onClick={onClick}>+ #drone</ChipButton>);

    await userEvent.click(screen.getByRole('button', { name: '+ #drone' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
