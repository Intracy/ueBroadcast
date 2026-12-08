// Offline-Bilder der Runner: liegen im Hintergrund unter dem Feed und sind zu sehen,
// solange vom Runner kein Bild kommt (nicht verbunden, Abbruch, offline).

export interface OfflineImage {
  id: string;
  name: string;
  url: string;
  thumb: string;
  /** Namen, bei denen das Bild automatisch passt (klein geschrieben) */
  match: string[];
}

const img = (id: string, name: string, match: string[]): OfflineImage => ({
  id,
  name,
  url: `/offline/${id}.webp`,
  thumb: `/offline/${id}-thumb.webp`,
  match,
});

export const OFFLINE_IMAGES: OfflineImage[] = [
  img('benji', 'Benji', ['benji', 'benji64']),
  img('daevid', 'Dävid', ['dävid', 'daevid', 'derumlautmann']),
  img('dwhatever', 'DWhatever', ['dwhatever']),
  img('elee', 'Elee', ['elee']),
  img('faister', 'Faister', ['faister']),
  img('gtl', 'Gutelaunetyp (GTL)', ['gtl', 'gutelaunetyp']),
  img('huebi', 'Huebi', ['huebi']),
  img('nerdi', 'Nerdovernews (Nerdi)', ['nerdi', 'nerdovernews']),
  img('sephiron', 'Sephiron', ['sephiron']),
];

/** Einstellung „kein Offline-Bild“ */
export const OFFLINE_NONE = 'none';

/**
 * Welches Bild gilt? Leer = automatisch nach Name oder Twitch-Kanal, „none“ = keins,
 * sonst die ID eines Bildes (oder eine eigene Adresse).
 */
export function offlineImageFor(choice: string | undefined, names: Array<string | undefined>): string | null {
  const c = (choice ?? '').trim();
  if (c === OFFLINE_NONE) return null;
  if (c) {
    const byId = OFFLINE_IMAGES.find((i) => i.id === c);
    if (byId) return byId.url;
    if (c.startsWith('/') || /^https?:\/\//.test(c)) return c;
    return null;
  }
  const wanted = names.map((n) => (n ?? '').trim().toLowerCase()).filter(Boolean);
  return OFFLINE_IMAGES.find((i) => i.match.some((m) => wanted.includes(m)))?.url ?? null;
}
