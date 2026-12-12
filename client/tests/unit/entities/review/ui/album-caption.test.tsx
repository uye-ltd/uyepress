import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AlbumCaption } from '@/entities/review';

describe('AlbumCaption', () => {
  it('writes artist, album with year, and label on three lines', () => {
    render(<AlbumCaption artist="Lustmord" album="Heresy" year={1990} label="Cold Meat" />);

    expect(screen.getByText('Lustmord')).toBeVisible();
    expect(screen.getByText('Heresy, 1990')).toBeVisible();
    expect(screen.getByText('(Cold Meat)')).toBeVisible();
  });

  it('keeps the lines apart in its accessible text', () => {
    render(<AlbumCaption artist="Lustmord" album="Heresy" year={1990} label="Cold Meat" />);

    expect(document.body.textContent).toBe('Lustmord Heresy, 1990 (Cold Meat)');
  });

  it('drops a missing year and label', () => {
    render(<AlbumCaption artist="Lustmord" album="Heresy" year={null} label={null} />);

    expect(screen.getByText('Heresy')).toBeVisible();
    expect(screen.queryByText(/\(/)).toBeNull();
  });
});
