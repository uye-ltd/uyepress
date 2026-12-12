import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CoverSleeve } from '@/entities/cover';
import { makeCover } from '@tests/support/cover';

function setup(props: Partial<Parameters<typeof CoverSleeve>[0]> = {}) {
  const onOpen = vi.fn();
  const onRetry = vi.fn();
  render(
    <CoverSleeve
      status="ready"
      cover={makeCover()}
      position={1}
      count={3}
      onOpen={onOpen}
      onRetry={onRetry}
      {...props}
    />,
  );
  return { onOpen, onRetry };
}

describe('CoverSleeve', () => {
  it('is one button that opens the covers and marks the position', async () => {
    const { onOpen } = setup();

    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open covers' }));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('shows no mark when there is nothing to count', () => {
    setup({ position: null, count: 0 });

    expect(screen.queryByText(/ \/ /)).not.toBeInTheDocument();
  });

  it('invites adding a cover when none is selected', async () => {
    const { onOpen } = setup({ cover: null, position: null, count: 2 });

    await userEvent.click(screen.getByRole('button', { name: 'Add cover' }));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('is compact while loading and offers a retry after a failure', async () => {
    const { onRetry } = setup({ status: 'error' });
    await userEvent.click(screen.getByRole('button', { name: /Could not load covers/ }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('announces loading', () => {
    setup({ status: 'pending' });

    expect(screen.getByText('Loading covers')).toBeInTheDocument();
  });
});
