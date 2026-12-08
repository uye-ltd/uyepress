import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { CoverThumbnail } from '@/entities/cover';

describe('CoverThumbnail', () => {
  it('shows the image and falls back to a placeholder when it fails', () => {
    render(<CoverThumbnail src="/x.jpg" alt="Cover of Heresy" size="lg" />);

    fireEvent.error(screen.getByRole('img', { name: 'Cover of Heresy' }));

    expect(screen.getByRole('img', { name: 'Cover of Heresy' }).tagName).toBe('SPAN');
  });

  it('hides a decorative placeholder', () => {
    render(<CoverThumbnail src={null} alt="" />);

    expect(screen.queryByRole('img', { hidden: true })).not.toBeInTheDocument();
  });
});
