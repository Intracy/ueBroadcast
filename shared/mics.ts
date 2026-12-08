// Runner-Mikrofone: welches Mikro ist auf Sendung offen?
import type { Composition, LayoutDef } from './types';
import { hostOf } from './host';

/** auto = folgt dem Bild, on = immer offen, off = immer zu */
export type MicMode = 'auto' | 'on' | 'off';

export const MIC_MODES: MicMode[] = ['auto', 'on', 'off'];

/** Ab dieser Fläche (Anteil am Bild) gilt ein Runner als „groß im Bild“ */
const LARGE_SLOT = 0.2;
/** Höchstens so viele Runner dürfen im Automatik-Modus gleichzeitig sprechen */
const MAX_AUTO_OPEN = 2;

/**
 * Automatik: offen sind die Mikros der Runner, die groß im Bild sind (Einzel, Haupt, Duell) –
 * höchstens zwei. Bei vielen gleich großen Kacheln (4er, Alle) und im Kommentar-Vollbild sind alle zu.
 * Feste Einstellungen (an/aus) gehen immer vor.
 */
export function openMics(
  layout: LayoutDef | undefined,
  comp: Composition,
  micFeedIds: Iterable<string>,
  modes: ReadonlyMap<string, MicMode>,
): Set<string> {
  const auto = new Set<string>();
  if (layout && hostOf(comp).mode !== 'full') {
    const large = layout.slots
      .filter((s) => s.w * s.h >= LARGE_SLOT)
      .map((s) => comp.slots[s.id])
      .filter((f): f is string => !!f);
    if (large.length <= MAX_AUTO_OPEN) large.forEach((f) => auto.add(f));
  }
  const open = new Set<string>();
  for (const id of micFeedIds) {
    const mode = modes.get(id) ?? 'auto';
    if (mode === 'on' || (mode === 'auto' && auto.has(id))) open.add(id);
  }
  return open;
}

/** Nächster Modus beim Durchschalten in der Regie: Auto → An → Aus → Auto */
export const nextMicMode = (m: MicMode): MicMode => (m === 'auto' ? 'on' : m === 'on' ? 'off' : 'auto');
