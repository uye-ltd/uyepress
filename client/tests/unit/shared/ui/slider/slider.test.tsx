import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Slider } from '@/shared/ui';

describe('Slider', () => {
  it('says its value in words and reports a choice', () => {
    const onValueChange = vi.fn();
    const onValueCommit = vi.fn();
    render(
      <Slider
        label="Seek"
        value={30}
        max={90}
        formatValue={(value) => `${String(value)} seconds`}
        onValueChange={onValueChange}
        onValueCommit={onValueCommit}
      />,
    );
    const slider = screen.getByRole('slider', { name: 'Seek' });
    expect(slider).toHaveAttribute('aria-valuetext', '30 seconds');

    fireEvent.keyDown(slider, { key: 'ArrowRight' });

    expect(onValueChange.mock.calls[0]?.[0]).toBe(31);
    expect(onValueCommit.mock.calls[0]?.[0]).toBe(31);
  });

  it('can be disabled', () => {
    render(
      <Slider
        label="Seek"
        value={0}
        max={1}
        disabled
        formatValue={String}
        onValueChange={vi.fn()}
        onValueCommit={vi.fn()}
      />,
    );

    expect(screen.getByRole('slider')).toBeDisabled();
  });
});
