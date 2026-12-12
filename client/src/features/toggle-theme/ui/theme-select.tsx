import type { ReactNode } from 'react';

import { SegmentedControl } from '@/shared/ui';
import type { SegmentedOption } from '@/shared/ui';

import { THEMES, useThemeStore } from '../model/theme-store';
import type { Theme } from '../model/theme-store';

const labels: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' };

const options: readonly SegmentedOption<Theme>[] = THEMES.map((value) => ({
  value,
  label: labels[value],
}));

/** Selects the color theme. */
export function ThemeSelect(): ReactNode {
  const theme = useThemeStore((state) => state.theme);
  const setTheme = useThemeStore((state) => state.setTheme);
  return (
    <SegmentedControl label="Theme" value={theme} options={options} onValueChange={setTheme} />
  );
}
