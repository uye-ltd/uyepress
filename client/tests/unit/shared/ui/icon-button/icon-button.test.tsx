import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { IconButton } from '@/shared/ui/icon-button';

describe('IconButton', () => {
  it('is named and titled by its label and acts on click', async () => {
    const onClick = vi.fn();
    render(<IconButton label="Close" icon="close" onClick={onClick} />);

    const button = screen.getByRole('button', { name: 'Close' });
    expect(button).toHaveAttribute('title', 'Close');
    await userEvent.click(button);

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('has a large outlined size', () => {
    render(<IconButton label="Upload" icon="plus" size="lg" />);

    expect(screen.getByRole('button', { name: 'Upload' })).toHaveAttribute('data-size', 'lg');
  });
});
