// Tabelle/Leaderboard als formatunabhängige Daten: Das Format liefert Zeilen und Spalten,
// das Overlay zeichnet daraus Band, Vollbild-Grafik und Lower Third.

/** gold/silver/bronze: Wertungsklassen (PRO, CHALLENGER, ROOKIE) */
export type BoardTone = 'good' | 'bad' | 'accent' | 'muted' | 'gold' | 'silver' | 'bronze';

export interface BoardCell {
  text: string;
  tone?: BoardTone;
}

export interface BoardColumn {
  key: string;
  label: string;
  /** Zahlen rechtsbündig in Monospace */
  numeric?: boolean;
}

export interface BoardRow {
  feedId: string;
  rank: number;
  name: string;
  /** Wert, nach dem die Tabelle sortiert ist (z. B. Bestzeit) */
  value: string;
  /** Kurzer Zusatz für kompakte Ansichten, z. B. „34/70 ★ · 28:35“ */
  detail: string;
  /** Erreichte Sterne, z. B. „34/70 ★“ (Mini-Tabelle; fehlt: detail) */
  stars?: string;
  /** Aktuelle Run-Zeit, nur solange ein Run läuft */
  time?: string;
  /** Kein Bild vom Runner – Status rot */
  offline?: boolean;
  /** Runner ist gerade aktiv (Run läuft) */
  active: boolean;
  /** Spalten der Vollbild-Grafik */
  cells: Record<string, BoardCell>;
  /** Profilbild des Runners */
  avatar?: string | null;
}

export interface BoardData {
  title: string;
  /** Wonach sortiert ist, z. B. „Beste Zeit“ */
  valueLabel: string;
  /** Zusatz wie die Kategorie („70 Star“) */
  badge?: string;
  columns: BoardColumn[];
  rows: BoardRow[];
  footer?: string;
  /** Spalten für die Solo-Stats (Einzelansicht), in dieser Reihenfolge; fehlt: die ersten sechs */
  soloColumns?: string[];
}

/** Profilbilder der Feeds an die Zeilen hängen (das Format kennt sie nicht). */
export function withAvatars(
  data: BoardData | null,
  feeds: ReadonlyArray<{ id: string; avatar: string | null }>,
): BoardData | null {
  if (!data) return data;
  const byId = new Map(feeds.map((f) => [f.id, f.avatar]));
  if (![...byId.values()].some(Boolean)) return data;
  return { ...data, rows: data.rows.map((r) => ({ ...r, avatar: r.avatar ?? byId.get(r.feedId) ?? null })) };
}
