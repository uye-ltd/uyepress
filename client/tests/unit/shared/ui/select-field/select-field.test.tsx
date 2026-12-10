import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { SelectField } from '@/shared/ui';

const options = [
  { value: 'a', label: 'First' },
  { value: 'b', label: 'Second' },
  { value: 'c', label: 'Third' },
] as const;

describe('SelectField', () => {
  it('shows the selected label and closes after a choice', async () => {
    const onValueChange = vi.fn();
    render(
      <SelectField label="Status" value="a" options={options} onValueChange={onValueChange} />,
    );
    const field = screen.getByRole('combobox', { name: 'Status' });
    expect(field).toHaveTextContent('First');

    await userEvent.click(field);
    await userEvent.click(await screen.findByRole('option', { name: 'Second' }));

    expect(onValueChange).toHaveBeenCalledWith('b');
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });
  });

  it('opens and closes from the keyboard', async () => {
    render(<SelectField label="Status" value="a" options={options} onValueChange={vi.fn()} />);

    await userEvent.tab();
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(await screen.findByRole('listbox')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    });
  });
});
