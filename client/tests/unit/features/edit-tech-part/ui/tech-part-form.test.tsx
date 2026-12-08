import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { TagSuggestion, TechPart } from '@/entities/review';
import { TechPartForm } from '@/features/edit-tech-part';
import { makeTech } from '@tests/support/review';

const auto = makeTech({
  year: 2023,
  label: 'Cold Spring',
  tags: ['dark_ambient', 'drone'],
  links: makeTech().links.map((slot) =>
    slot.service === 'bandcamp' ? { ...slot, url: 'https://x.bandcamp.com/album/a' } : slot,
  ),
});

const suggestions: TagSuggestion[] = [
  { name: 'Dark Ambient', hashtag: 'dark_ambient', kind: 'genre', weight: 1, source_count: 2 },
  { name: 'Space Ambient', hashtag: 'space_ambient', kind: 'style', weight: 0.7, source_count: 1 },
];

function Harness({
  onChange,
  disabled = false,
}: {
  readonly onChange: (tech: TechPart) => void;
  readonly disabled?: boolean;
}): ReactNode {
  const [tech, setTech] = useState(auto);
  return (
    <TechPartForm
      tech={tech}
      techAuto={auto}
      suggestions={suggestions}
      disabled={disabled}
      onChange={(next) => {
        setTech(next);
        onChange(next);
      }}
    />
  );
}

describe('TechPartForm', () => {
  it('shows a reset button only for fields that differ from the dossier', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    expect(screen.queryByRole('button', { name: /Reset/ })).not.toBeInTheDocument();

    await userEvent.type(screen.getByRole('textbox', { name: 'Label' }), ' Records');
    await userEvent.clear(screen.getByRole('textbox', { name: 'Year' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Year' }), '1999');

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ label: 'Cold Spring Records', year: 1999 }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reset label to dossier value' }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ label: 'Cold Spring', year: 1999 }),
    );
    expect(
      screen.queryByRole('button', { name: 'Reset label to dossier value' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset year to dossier value' })).toBeVisible();
  });

  it('edits hashtags: remove, add a suggestion, and add a custom one', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const tags = screen.getByRole('list', { name: 'Hashtags' });
    expect(screen.queryByRole('button', { name: 'Add #dark_ambient' })).not.toBeInTheDocument();

    await userEvent.click(within(tags).getByRole('button', { name: 'Remove #drone' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add #space_ambient' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Add hashtag' }), 'Post-Rock{Enter}');

    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ tags: ['dark_ambient', 'space_ambient', 'post_rock'] }),
    );
    expect(screen.getByRole('textbox', { name: 'Add hashtag' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Reset hashtags to dossier value' })).toBeVisible();

    await userEvent.type(screen.getByRole('textbox', { name: 'Add hashtag' }), '{Backspace}');
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ tags: ['dark_ambient', 'space_ambient'] }),
    );
  });

  it('edits link slots and hides a service', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await userEvent.type(screen.getByRole('textbox', { name: 'Spotify URL' }), 'https://s');
    await userEvent.click(screen.getByRole('switch', { name: 'Show Bandcamp link' }));

    const last = onChange.mock.lastCall?.[0] as TechPart;
    expect(last.links.find((slot) => slot.service === 'spotify')?.url).toBe('https://s');
    expect(last.links.find((slot) => slot.service === 'bandcamp')?.enabled).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Reset links to dossier value' }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ links: auto.links }));
  });

  it('locks every field while disabled', () => {
    render(<Harness onChange={vi.fn()} disabled />);

    expect(screen.getByRole('textbox', { name: 'Artist' })).toBeDisabled();
    expect(screen.getByRole('group', { name: 'Tech part' })).toBeDisabled();
  });
});
