import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { VisuallyHidden } from '@/shared/ui';

describe('VisuallyHidden', () => {
  it('keeps its text available to assistive technology', () => {
    render(<VisuallyHidden>Edit channel</VisuallyHidden>);

    expect(screen.getByText('Edit channel')).toBeInTheDocument();
  });
});
