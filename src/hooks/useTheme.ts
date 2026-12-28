import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { crossfade } from '../lib/motion/motion';

/** What the person chose; `system` follows the computer's appearance as it changes. */
export type ThemeChoice = 'light' | 'dark' | 'system';
type Theme = 'light' | 'dark';

const THEME_KEY = 'annoto-theme';
/** Every control showing the theme hears a choice made in another. */
const CHANGED = 'annoto:theme';
const DARK = '(prefers-color-scheme: dark)';
/** What a phone paints around the page: --surface-app of each theme, as index.html starts with it. */
const AROUND: Record<Theme, string> = { light: '#fafafa', dark: '#0a0a0a' };

function storedChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
  } catch {
    return 'system';
  }
}

const systemTheme = (): Theme => (window.matchMedia(DARK).matches ? 'dark' : 'light');

/** One string, so the snapshot stays equal while nothing changed. */
function snapshot(): string {
  const choice = storedChoice();
  return `${choice}:${choice === 'system' ? systemTheme() : choice}`;
}

function subscribe(onChange: () => void): () => void {
  const system = window.matchMedia(DARK);
  system.addEventListener?.('change', onChange);
  window.addEventListener(CHANGED, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    system.removeEventListener?.('change', onChange);
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function useTheme(): { choice: ThemeChoice; theme: Theme; setChoice: (c: ThemeChoice) => void; toggle: () => void } {
  const [choice, theme] = useSyncExternalStore(subscribe, snapshot).split(':') as [ThemeChoice, Theme];
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', AROUND[theme]);
  }, [theme]);

  const setChoice = useCallback((c: ThemeChoice) => {
    try {
      localStorage.setItem(THEME_KEY, c);
    } catch {
      /* ignore storage failures */
    }
    // Every reader hears it inside the crossfade, so the page is drawn in the new theme once.
    crossfade(() => flushSync(() => { window.dispatchEvent(new Event(CHANGED)); }));
  }, []);
  const toggle = useCallback(() => setChoice(theme === 'dark' ? 'light' : 'dark'), [theme, setChoice]);
  return { choice, theme, setChoice, toggle };
}
