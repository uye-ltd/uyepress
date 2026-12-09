import { act, render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';

import {
  applyStoredTheme,
  applyTheme,
  useApplyTheme,
} from '@/features/toggle-theme/model/apply-theme';
import { useThemeStore } from '@/features/toggle-theme/model/theme-store';
import { ThemeSelect } from '@/features/toggle-theme/ui/theme-select';

afterEach(() => {
  act(() => {
    useThemeStore.getState().setTheme('system');
  });
  localStorage.clear();
  delete document.documentElement.dataset['theme'];
});

describe('ThemeSelect', () => {
  it('stores the selected theme', async () => {
    render(<ThemeSelect />);

    await userEvent.click(
      within(screen.getByRole('group', { name: 'Theme' })).getByRole('button', { name: 'Dark' }),
    );

    expect(useThemeStore.getState().theme).toBe('dark');
    expect(localStorage.getItem('app-theme')).toContain('"dark"');
  });
});

describe('applyTheme', () => {
  it('sets an explicit theme and clears it for system', () => {
    const root = document.createElement('html');

    applyTheme('light', root);
    expect(root.dataset['theme']).toBe('light');

    applyTheme('system', root);
    expect(root.dataset['theme']).toBeUndefined();
  });

  it('applies the stored theme', () => {
    useThemeStore.setState({ theme: 'light' });

    applyStoredTheme();

    expect(document.documentElement.dataset['theme']).toBe('light');
  });

  it('follows the store', () => {
    renderHook(() => {
      useApplyTheme();
    });

    act(() => {
      useThemeStore.getState().setTheme('dark');
    });

    expect(document.documentElement.dataset['theme']).toBe('dark');
  });
});
