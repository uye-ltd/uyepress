import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AboutPage } from '@/pages/about/ui/about-page';

describe('AboutPage', () => {
  it('renders the page heading', () => {
    render(<AboutPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'About' })).toBeVisible();
  });
});
