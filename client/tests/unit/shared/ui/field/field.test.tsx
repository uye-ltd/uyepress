import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Field } from '@/shared/ui/field';

describe('Field', () => {
  it('shows the label, description, and error around its control', () => {
    render(
      <Field label="Title" description="Shown in the list" error="Required">
        <input aria-label="Title input" />
      </Field>,
    );

    expect(screen.getByText('Title')).toBeInTheDocument();
    expect(screen.getByText('Shown in the list')).toBeInTheDocument();
    expect(screen.getByText('Required')).toBeInTheDocument();
  });

  it('keeps a hidden label in the document', () => {
    render(
      <Field label="Search" hideLabel labelAction={<button type="button">Reset</button>}>
        <input aria-label="Search input" />
      </Field>,
    );

    expect(screen.getByText('Search')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeInTheDocument();
  });
});
