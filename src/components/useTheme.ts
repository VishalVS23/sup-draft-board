// Light / dark mode, shared by the main window and the presenter window.
import { useEffect, useState } from 'react';
import type { Settings } from '../types';

/**
 * Applies the theme to the page (<html data-theme="dark|light">) and returns true when dark.
 * "system" follows the computer's setting, and updates live if it changes.
 */
export function useTheme(theme: Settings['theme']): boolean {
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const dark = theme === 'dark' || (theme === 'system' && systemDark);
  useEffect(() => void (document.documentElement.dataset.theme = dark ? 'dark' : 'light'), [dark]);
  return dark;
}
