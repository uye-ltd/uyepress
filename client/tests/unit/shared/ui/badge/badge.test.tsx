import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Badge, Skeleton } from '@/shared/ui';

describe('Badge and Skeleton', () => {
  it('render their content and loading state', () => {
    render(
      <>
        <Badge tone="success">Published</Badge>
        <Skeleton label="Loading dossier" lines={2} />
      </>,
    );

    expect(screen.getByText('Published')).toBeVisible();
    expect(screen.getByRole('status', { name: 'Loading dossier' })).toBeVisible();
  });

  it('marks the highlight tone', () => {
    render(<Badge tone="highlight">Draft</Badge>);

    expect(screen.getByText('Draft')).toHaveAttribute('data-tone', 'highlight');
  });
});
