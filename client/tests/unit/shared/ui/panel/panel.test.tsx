import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Panel } from '@/shared/ui';

describe('Panel', () => {
  it('is a region named by its title', () => {
    render(
      <Panel title="Channels">
        <p>Body</p>
      </Panel>,
    );

    expect(screen.getByRole('region', { name: 'Channels' })).toHaveTextContent('Body');
    expect(screen.getByRole('heading', { level: 2, name: 'Channels' })).toBeInTheDocument();
  });

  it('uses the requested heading level', () => {
    render(
      <Panel title="Nested" headingLevel={3}>
        <p>Body</p>
      </Panel>,
    );

    expect(screen.getByRole('heading', { level: 3, name: 'Nested' })).toBeInTheDocument();
  });

  it('is named by its label when it has no title', () => {
    render(
      <Panel label="Tech part">
        <p>Body</p>
      </Panel>,
    );

    expect(screen.getByRole('region', { name: 'Tech part' })).toBeInTheDocument();
  });
});
