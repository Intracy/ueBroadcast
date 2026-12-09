import { useEffect, useRef, useState } from 'react';

/**
 * Hält eine Grafik nach dem Ausblenden noch `exitMs` lang sichtbar, damit sie herausanimieren kann.
 * `value` null = ausgeblendet. Solange sie herausläuft, bleibt der letzte Wert erhalten und `leaving` ist true.
 * Wird sie währenddessen wieder eingeblendet, bricht das Herausanimieren ab.
 */
export function usePresence<T>(value: T | null, exitMs: number): { value: T | null; leaving: boolean } {
  const [state, setState] = useState<{ value: T | null; leaving: boolean }>({ value, leaving: false });
  const last = useRef<T | null>(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (value !== null) {
      last.current = value;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      setState((s) => (s.value === value && !s.leaving ? s : { value, leaving: false }));
      return;
    }
    if (last.current === null || timer.current) return;
    setState({ value: last.current, leaving: true });
    timer.current = setTimeout(() => {
      timer.current = null;
      last.current = null;
      setState({ value: null, leaving: false });
    }, exitMs);
  }, [value, exitMs]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Beim Einblenden sofort den neuen Wert zeigen (nicht erst nach dem Effekt)
  if (value !== null) return { value, leaving: false };
  return state;
}

/** Dauer des Herausanimierens der Vollbild-Tabelle: Zeilen nacheinander, dann Ausblenden. */
export function fullBoardExitMs(rows: number): number {
  return 420 + Math.min(rows, 16) * 30 + 200;
}

/** Dauer des Herausanimierens der Lower Thirds (Mini-Tabelle, Solo-Stats). */
export const LOWER_BOARD_EXIT_MS = 420;
