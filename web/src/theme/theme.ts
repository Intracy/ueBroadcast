import { useSyncExternalStore } from 'react';

// Farbschema der Regie: dunkel (Standard am Regieplatz), hell oder wie das System.
// Gilt pro Browser; index.html setzt es schon vor dem ersten Zeichnen, damit nichts aufblitzt.
export type ThemeMode = 'dark' | 'light' | 'system';

const KEY = 'ueb.theme';
const listeners = new Set<() => void>();

function read(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {
    /* Speicher nicht verfügbar */
  }
  return 'dark';
}

let mode: ThemeMode = read();

export function setTheme(next: ThemeMode) {
  mode = next;
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* gilt dann nur bis zum Neuladen */
  }
  for (const l of listeners) l();
}

export const NEXT_THEME: Record<ThemeMode, ThemeMode> = { dark: 'light', light: 'system', system: 'dark' };
export const THEME_LABEL: Record<ThemeMode, string> = { dark: 'Dunkel', light: 'Hell', system: 'Wie System' };

export function useTheme(): ThemeMode {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => mode,
  );
}
