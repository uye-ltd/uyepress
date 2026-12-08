import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { SelectField, Switch } from '@/shared/ui';

describe('Switch and SelectField', () => {
  it('toggles and selects', async () => {
    const onCheckedChange = vi.fn();
    const onValueChange = vi.fn();
    render(
      <>
        <Switch label="Show link" checked onCheckedChange={onCheckedChange} />
        <SelectField
          label="Status"
          value="a"
          onValueChange={onValueChange}
          options={[
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
          ]}
        />
      </>,
    );

    await userEvent.click(screen.getByRole('switch', { name: 'Show link' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'b');

    expect(onCheckedChange).toHaveBeenCalledWith(false);
    expect(onValueChange).toHaveBeenCalledWith('b');
  });
});
