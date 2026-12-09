import { useEffect, useRef, useState, type ComponentType } from 'react';
import type { Branding } from '../../../shared/types';
import { Backdrop } from './EventBackdrop';
import './rules.css';

/** So lange fliegen die Elemente einer Folie hinaus, bevor die nächste hereinkommt (siehe rules.css). */
export const RULES_OUT_MS = 520;

/**
 * Regeln als Folien im Vollbild. Beim Umschalten fliegen alle Elemente der alten Folie hinaus,
 * danach die der neuen herein. `slide` null = ausgeblendet (die letzte Folie fliegt hinaus, dann
 * blendet der Hintergrund aus).
 */
export function RulesStage({
  slide,
  slides,
  branding = {},
}: {
  slide: number | null;
  slides: ComponentType[];
  branding?: Branding;
}) {
  const want = slide !== null && slides.length ? Math.max(0, Math.min(slides.length - 1, slide)) : null;
  const [shown, setShown] = useState<{ slide: number | null; leaving: boolean }>({ slide: want, leaving: false });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (want === shown.slide && !shown.leaving) return;
    if (shown.slide === null) {
      setShown({ slide: want, leaving: false });
      return;
    }
    if (timer.current) return; // läuft gerade hinaus – danach gilt der dann aktuelle Wunsch
    setShown((s) => ({ ...s, leaving: true }));
    timer.current = setTimeout(() => {
      timer.current = null;
      setShown({ slide: null, leaving: false });
    }, RULES_OUT_MS);
  }, [want, shown]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // Zwischen zwei Folien bleibt der Hintergrund stehen; ausgeblendet wird er erst, wenn keine mehr kommt
  const visible = shown.slide !== null || want !== null;
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) {
      setMounted(true);
      return;
    }
    const t = setTimeout(() => setMounted(false), 400);
    return () => clearTimeout(t);
  }, [visible]);
  if (!mounted && !visible) return null;

  const Slide = shown.slide !== null ? slides[shown.slide] : null;
  return (
    <div className={`rl-stage ${visible ? '' : 'hiding'}`}>
      <Backdrop branding={branding}>
        {Slide && (
          <div key={shown.slide} className={`rl-slide ${shown.leaving ? 'leaving' : ''}`}>
            <Slide />
          </div>
        )}
      </Backdrop>
    </div>
  );
}
