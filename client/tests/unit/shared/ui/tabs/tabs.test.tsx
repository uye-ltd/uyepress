import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Tabs } from '@/shared/ui';

describe('Tabs', () => {
  it('switches panels with clicks and arrow keys', async () => {
    const onValueChange = vi.fn();
    render(
      <Tabs
        label="Sections"
        onValueChange={onValueChange}
        items={[
          { value: 'a', label: 'First', content: 'Alpha' },
          { value: 'b', label: 'Second', content: 'Beta' },
        ]}
      />,
    );
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Alpha');

    await userEvent.click(screen.getByRole('tab', { name: 'Second' }));

    expect(screen.getByRole('tabpanel')).toHaveTextContent('Beta');
    expect(onValueChange).toHaveBeenCalledWith('b');
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'First' })).toHaveFocus();
  });

  it('can be controlled', () => {
    render(
      <Tabs
        label="Sections"
        value="b"
        items={[
          { value: 'a', label: 'A', content: 'x' },
          { value: 'b', label: 'B', content: 'y' },
        ]}
      />,
    );

    expect(screen.getByRole('tab', { name: 'B' })).toHaveAttribute('aria-selected', 'true');
  });

  it('marks the variant on the list and tabs', () => {
    render(
      <Tabs
        label="Dossier"
        variant="secondary"
        items={[{ value: 'a', label: 'First', content: 'Alpha' }]}
      />,
    );

    expect(screen.getByRole('tablist', { name: 'Dossier' })).toHaveAttribute(
      'data-variant',
      'secondary',
    );
    expect(screen.getByRole('tab', { name: 'First' })).toHaveAttribute('data-variant', 'secondary');
  });
});
