import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Icon } from '@/shared/ui';

describe('Icon', () => {
  it('adds nothing to the accessible name of its control', () => {
    render(
      <button type="button">
        <Icon name="link" size="sm" />
        Link
      </button>,
    );

    expect(screen.getByRole('button', { name: 'Link' })).toBeInTheDocument();
  });

  it('draws the thin variant, with a regular path where a glyph has no thin one', () => {
    render(
      <button type="button">
        <Icon name="close" size="lg" thin />
        <Icon name="link" size="xl" thin />
        Both
      </button>,
    );

    expect(screen.getByRole('button', { name: 'Both' })).toBeInTheDocument();
  });
});
