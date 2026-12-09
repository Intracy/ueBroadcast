// Ton der Runner: Spielton und Mikrofon getrennt – wer ist auf Sendung zu hören?
import type { Composition, LayoutDef } from './types';
import { HOST_FEED_ID, hostOf } from './host';

/** auto = folgt dem Bild, on = hörbar, solange der Runner im Programmbild ist, off = stumm */
export type MicMode = 'auto' | 'on' | 'off';
/** Gleiche Modi für den Spielton */
export type AudioMode = MicMode;

export const MIC_MODES: MicMode[] = ['auto', 'on', 'off'];

/** Bis zu so vielen Kacheln (Einzel, Duell) sind die gezeigten Runner automatisch zu hören */
const AUTO_MAX_SLOTS = 2;

/** Runner im Programmbild (ohne Kommentar-Kamera); im Kommentar-Vollbild niemand. */
export function runnersOnAir(layout: LayoutDef | undefined, comp: Composition): Set<string> {
  const out = new Set<string>();
  if (!layout || hostOf(comp).mode === 'full') return out;
  for (const s of layout.slots) {
    const f = comp.slots[s.id];
    if (f && f !== HOST_FEED_ID) out.add(f);
  }
  return out;
}

/**
 * Wer ist zu hören? Automatik: in Einzel und Duell die gezeigten Runner, in Szenen mit mehr Kacheln
 * (Haupt + 3, 4er … Alle) und im Kommentar-Vollbild niemand – dort wählt die Regie per Knopf („An“).
 * „An“ gilt, solange der Runner im Bild ist; „Aus“ immer.
 */
export function audibleFeeds(
  layout: LayoutDef | undefined,
  comp: Composition,
  feedIds: Iterable<string>,
  modes: ReadonlyMap<string, AudioMode>,
): Set<string> {
  const onAir = runnersOnAir(layout, comp);
  const auto = layout && layout.slots.length <= AUTO_MAX_SLOTS ? onAir : new Set<string>();
  const open = new Set<string>();
  for (const id of feedIds) {
    const mode = modes.get(id) ?? 'auto';
    if ((mode === 'on' && onAir.has(id)) || (mode === 'auto' && auto.has(id))) open.add(id);
  }
  return open;
}

/** Mikros: gleiche Regel wie der Spielton */
export const openMics = audibleFeeds;

/** Nächster Modus beim Durchschalten in der Regie: Auto → An → Aus → Auto */
export const nextMicMode = (m: MicMode): MicMode => (m === 'auto' ? 'on' : m === 'on' ? 'off' : 'auto');

/** Standard-Pegel in OBS (dB): Runner leiser, damit die Kommentatoren darüber sprechen können */
export const DEFAULT_GAME_DB = -14;
export const DEFAULT_MIC_DB = -10;
/** Kommentar-Ton: voller Pegel am Fader (die Lautstärke selbst stellt man am Mikro bzw. per Gain in OBS ein) */
export const DEFAULT_COMMENTARY_DB = 0;
