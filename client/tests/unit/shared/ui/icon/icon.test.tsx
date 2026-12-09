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
});
