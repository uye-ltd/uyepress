import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { ScrollRegion } from '@/shared/ui';

describe('ScrollRegion', () => {
  it('takes the keyboard focus', async () => {
    render(<ScrollRegion label="Post">Long text</ScrollRegion>);

    await userEvent.tab();

    expect(screen.getByRole('group', { name: 'Post' })).toHaveFocus();
  });
});
