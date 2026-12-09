import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Cell, CellGrid, SectionLabel } from '@/shared/ui';

describe('CellGrid and SectionLabel', () => {
  it('renders cells in a div grid by default', () => {
    render(
      <CellGrid layout="quad">
        <Cell>
          <SectionLabel>Artist</SectionLabel>
        </Cell>
        <Cell>Album</Cell>
      </CellGrid>,
    );

    expect(screen.getByText('Artist')).toBeVisible();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('renders a list of cells on request', () => {
    render(
      <CellGrid list>
        <Cell as="li">Spotify</Cell>
        <Cell as="li">Bandcamp</Cell>
      </CellGrid>,
    );

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });
});
