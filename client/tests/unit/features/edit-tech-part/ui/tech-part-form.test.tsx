import { render, screen, waitFor, within } from '@testing-library/react';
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

  it('renames a hashtag in place with Enter and returns the focus', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await userEvent.click(screen.getByRole('button', { name: 'Edit #dark_ambient' }));
    const field = screen.getByRole('textbox', { name: 'Edit #dark_ambient' });
    expect(field).toHaveFocus();
    await userEvent.keyboard('Post-Rock{Enter}');

    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tags: ['post_rock', 'drone'] }),
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Edit #post_rock' })).toHaveFocus();
    });
  });

  it('saves an edited hashtag when another one is clicked', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await userEvent.click(screen.getByRole('button', { name: 'Edit #dark_ambient' }));
    await userEvent.keyboard('noise');
    await userEvent.click(screen.getByRole('button', { name: 'Edit #drone' }));

    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tags: ['noise', 'drone'] }),
    );
    expect(screen.getByRole('textbox', { name: 'Edit #drone' })).toHaveFocus();
  });

  it.each(['noise{Escape}', 'drone{Enter}', '{Backspace}{Enter}'])(
    'keeps the hashtag after %j',
    async (keys) => {
      const onChange = vi.fn();
      render(<Harness onChange={onChange} />);

      await userEvent.click(screen.getByRole('button', { name: 'Edit #dark_ambient' }));
      await userEvent.keyboard(keys);

      expect(onChange).not.toHaveBeenCalled();
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Edit #dark_ambient' })).toHaveFocus();
      });
    },
  );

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

  it('keeps an incomplete year local and shows an error until it is valid', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const year = screen.getByRole('textbox', { name: 'Year' });

    await userEvent.clear(year);
    onChange.mockClear();
    await userEvent.type(year, '199');

    expect(onChange).not.toHaveBeenCalled();
    expect(year).toHaveValue('199');
    expect(year).toBeInvalid();
    await userEvent.type(year, '9');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ year: 1999 }));
    expect(year).toBeValid();
    await userEvent.clear(year);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ year: null }));
  });

  it('shows a year set from outside while an incomplete one is typed, and on reset', async () => {
    const onChange = vi.fn();
    const view = render(
      <TechPartForm tech={auto} techAuto={auto} suggestions={[]} onChange={onChange} />,
    );
    const year = screen.getByRole('textbox', { name: 'Year' });

    await userEvent.type(year, '{Backspace}{Backspace}');
    expect(year).toHaveValue('20');
    view.rerender(
      <TechPartForm
        tech={{ ...auto, year: 2001 }}
        techAuto={auto}
        suggestions={[]}
        onChange={onChange}
      />,
    );

    expect(year).toHaveValue('2001');
  });

  it('limits the length of text fields and link URLs', () => {
    render(<Harness onChange={vi.fn()} />);

    expect(screen.getByRole('textbox', { name: 'Artist' })).toHaveAttribute('maxlength', '300');
    expect(screen.getByRole('textbox', { name: 'Album' })).toHaveAttribute('maxlength', '300');
    expect(screen.getByRole('textbox', { name: 'Label' })).toHaveAttribute('maxlength', '300');
    expect(screen.getByRole('textbox', { name: 'Spotify URL' })).toHaveAttribute(
      'maxlength',
      '2048',
    );
  });

  it('stops adding hashtags at the limit and says why', () => {
    const tags = Array.from({ length: 30 }, (_, index) => `tag${String(index)}`);
    const onChange = vi.fn();
    render(
      <TechPartForm
        tech={{ ...auto, tags }}
        techAuto={null}
        suggestions={suggestions}
        onChange={onChange}
      />,
    );

    expect(screen.getByRole('textbox', { name: 'Add hashtag' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit #tag0' })).toBeEnabled();
    expect(screen.getByText('Up to 30 hashtags')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Add #space_ambient' })).toBeDisabled();
  });

  it('locks every field while disabled', () => {
    render(<Harness onChange={vi.fn()} disabled />);

    expect(screen.getByRole('textbox', { name: 'Artist' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit #drone' })).toBeDisabled();
    expect(screen.getByRole('group', { name: 'Tech part' })).toBeDisabled();
  });

  describe('extra sources', () => {
    const withExtra = makeTech({
      extra_links: [{ name: 'Discogs', url: 'https://discogs.test/1', enabled: true }],
    });

    function ExtraHarness({
      initial,
      onChange,
    }: {
      readonly initial: TechPart;
      readonly onChange: (tech: TechPart) => void;
    }): ReactNode {
      const [tech, setTech] = useState(initial);
      return (
        <TechPartForm
          tech={tech}
          techAuto={null}
          suggestions={[]}
          onChange={(next) => {
            setTech(next);
            onChange(next);
          }}
        />
      );
    }

    it('adds a source from the inline form with focus and Enter', async () => {
      const onChange = vi.fn();
      render(<ExtraHarness initial={makeTech()} onChange={onChange} />);
      const trigger = screen.getByRole('button', { name: 'Add source' });
      expect(trigger).toHaveAttribute('aria-expanded', 'false');

      await userEvent.click(trigger);

      expect(trigger).toHaveAttribute('aria-expanded', 'true');
      const form = screen.getByRole('group', { name: 'New source' });
      expect(within(form).getByRole('textbox', { name: 'Name' })).toHaveFocus();
      await userEvent.type(within(form).getByRole('textbox', { name: 'Name' }), ' Discogs ');
      await userEvent.type(
        within(form).getByRole('textbox', { name: 'URL' }),
        'https://discogs.test/1{Enter}',
      );

      expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
          extra_links: [{ name: 'Discogs', url: 'https://discogs.test/1', enabled: true }],
        }),
      );
      expect(screen.queryByRole('group', { name: 'New source' })).not.toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Add source' })).toHaveFocus();
      });
      expect(screen.getByRole('textbox', { name: 'Discogs URL' })).toHaveValue(
        'https://discogs.test/1',
      );
    });

    it('shows errors and adds nothing for invalid input', async () => {
      const onChange = vi.fn();
      render(<ExtraHarness initial={withExtra} onChange={onChange} />);
      await userEvent.click(screen.getByRole('button', { name: 'Add source' }));
      const form = screen.getByRole('group', { name: 'New source' });

      await userEvent.click(within(form).getByRole('button', { name: 'Add' }));
      expect(within(form).getByText('Enter a name')).toBeInTheDocument();
      expect(within(form).getByText('Enter a URL')).toBeInTheDocument();

      await userEvent.type(within(form).getByRole('textbox', { name: 'Name' }), 'discogs');
      await userEvent.type(within(form).getByRole('textbox', { name: 'URL' }), 'nope{Enter}');
      expect(within(form).getByText('This name is already used')).toBeInTheDocument();
      expect(within(form).getByText('Enter a full http:// or https:// URL')).toBeInTheDocument();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('cancels with Escape and the Cancel button, returning focus to the trigger', async () => {
      render(<ExtraHarness initial={makeTech()} onChange={vi.fn()} />);
      const trigger = screen.getByRole('button', { name: 'Add source' });

      await userEvent.click(trigger);
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('group', { name: 'New source' })).not.toBeInTheDocument();
      await waitFor(() => {
        expect(trigger).toHaveFocus();
      });

      await userEvent.click(trigger);
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('group', { name: 'New source' })).not.toBeInTheDocument();
    });

    it('never passes an invalid or blank URL on, and restores the last valid one on blur', async () => {
      const onChange = vi.fn();
      render(<ExtraHarness initial={withExtra} onChange={onChange} />);
      const input = screen.getByRole('textbox', { name: 'Discogs URL' });

      await userEvent.clear(input);
      expect(input).toHaveValue('');
      expect(input).toBeInvalid();
      expect(screen.getByText('Enter a URL')).toBeInTheDocument();
      await userEvent.type(input, 'htt');
      expect(input).toHaveValue('htt');
      expect(onChange).not.toHaveBeenCalled();

      await userEvent.tab();
      expect(input).toHaveValue('https://discogs.test/1');

      await userEvent.clear(input);
      await userEvent.type(input, 'https://new.test');
      expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
          extra_links: [{ name: 'Discogs', url: 'https://new.test', enabled: true }],
        }),
      );
      for (const [tech] of onChange.mock.calls as [TechPart][]) {
        expect(tech.extra_links?.every((link) => link.url.startsWith('http'))).toBe(true);
      }
    });

    it('toggles and removes a source', async () => {
      const onChange = vi.fn();
      render(<ExtraHarness initial={withExtra} onChange={onChange} />);

      await userEvent.click(screen.getByRole('switch', { name: 'Show Discogs link' }));
      expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
          extra_links: [{ name: 'Discogs', url: 'https://discogs.test/1', enabled: false }],
        }),
      );

      await userEvent.click(screen.getByRole('button', { name: 'Remove Discogs' }));
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ extra_links: [] }));
      expect(screen.queryByRole('textbox', { name: 'Discogs URL' })).not.toBeInTheDocument();
    });

    it('disables adding at ten sources and says why', () => {
      const full = makeTech({
        extra_links: Array.from({ length: 10 }, (_, index) => ({
          name: `Source ${String(index)}`,
          url: 'https://a.test',
          enabled: true,
        })),
      });
      render(<ExtraHarness initial={full} onChange={vi.fn()} />);

      const trigger = screen.getByRole('button', { name: 'Add source' });
      expect(trigger).toBeDisabled();
      expect(trigger).toHaveAccessibleDescription('Up to 10 extra sources');
    });

    it('treats a tech part without extra sources as empty', () => {
      const bare: TechPart = { ...makeTech(), extra_links: undefined };
      render(<ExtraHarness initial={bare} onChange={vi.fn()} />);

      expect(screen.getByRole('button', { name: 'Add source' })).toBeEnabled();
    });
  });
});
