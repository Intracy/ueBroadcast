import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';

// Profilbilder der Runner von Twitch. Der Server lädt sie einmal und legt sie im Datenordner ab,
// damit Overlays auch dann ein Bild zeigen, wenn Twitch oder der Dienst gerade nicht antworten.

const TWITCH_LOGIN = /^[a-z0-9_]{3,25}$/;
const CDN_IMAGE = /^https:\/\/static-cdn\.jtvnw\.net\/[\w./-]+\.(png|jpe?g|webp|gif)$/i;
const MAX_BYTES = 3_000_000;
/** Bilder nach 3 Tagen still neu laden (Runner tauschen ihr Bild selten) */
const REFRESH_MS = 3 * 24 * 3600_000;
/** Nach einem Fehler nach 2 Minuten wieder versuchen */
const RETRY_MS = 2 * 60_000;

export const AVATAR_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

/** „https://twitch.tv/Elee“, „@Elee“, „Elee“ → „elee“; null, wenn es kein gültiger Kanalname ist. */
export function twitchLogin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^(www\.|m\.)?twitch\.tv\//, '')
    .replace(/^@/, '')
    .replace(/[/?#].*$/, '');
  return TWITCH_LOGIN.test(v) ? v : null;
}

export type Fetcher = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

interface Entry {
  file: string;
  /** Wann das Bild zuletzt neu war (Version der Adresse) */
  fetchedAt: number;
  /** Wann zuletzt bei Twitch nachgesehen wurde */
  checkedAt?: number;
  source: string;
}

/**
 * Ablage der Profilbilder unter data/avatars/<kanal>.<endung>.
 * Ereignisse: 'change' (ein Bild ist neu oder anders), 'log' (Text fürs Regie-Logbuch).
 */
export class AvatarStore extends EventEmitter {
  private index: Record<string, Entry> = {};
  private readonly queued = new Set<string>();
  private readonly failedAt = new Map<string, number>();
  private worker: Promise<void> | null = null;
  private retryTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly dir: string,
    /** null = nichts aus dem Netz laden (Tests) */
    private readonly fetcher: Fetcher | null = globalThis.fetch?.bind(globalThis) ?? null,
    private readonly now: () => number = Date.now,
    /** Pause zwischen zwei Bildern */
    private readonly gapMs = 700,
  ) {
    super();
    try {
      const file = join(dir, 'index.json');
      if (existsSync(file)) this.index = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Entry>;
    } catch {
      this.index = {};
    }
  }

  /** Adresse für Overlay und Regie; die Versionsnummer sorgt dafür, dass ein neues Bild nicht aus dem Cache kommt. */
  url(login: string | null): string | null {
    if (!login) return null;
    const e = this.index[login];
    if (!e || !existsSync(join(this.dir, e.file))) return null;
    return `/avatars/${login}?v=${e.fetchedAt.toString(36)}`;
  }

  /** Datei zu /avatars/<kanal> */
  file(login: string): { path: string; mime: string } | null {
    const e = this.index[twitchLogin(login) ?? ''];
    if (!e) return null;
    const path = join(this.dir, e.file);
    if (!existsSync(path)) return null;
    return { path, mime: AVATAR_MIME[extname(e.file).toLowerCase()] ?? 'application/octet-stream' };
  }

  /** Fehlende oder alte Bilder im Hintergrund laden; force = sofort neu laden. */
  ensure(logins: Iterable<string>, force = false): void {
    if (!this.fetcher) return;
    const t = this.now();
    for (const login of new Set(logins)) {
      if (this.queued.has(login)) continue;
      const e = this.index[login];
      if (!force) {
        if (e && t - (e.checkedAt ?? e.fetchedAt) < REFRESH_MS && existsSync(join(this.dir, e.file))) continue;
        if (t - (this.failedAt.get(login) ?? -Infinity) < RETRY_MS) continue;
      }
      this.queued.add(login);
    }
    this.worker ??= this.work().finally(() => (this.worker = null));
  }

  /** Wartet, bis die Warteschlange abgearbeitet ist (Tests, Aktion „neu laden“). */
  async settled(): Promise<void> {
    while (this.worker) await this.worker;
  }

  /** Nacheinander laden – der Dienst bremst viele gleichzeitige Anfragen. */
  private async work(): Promise<void> {
    let first = true;
    for (const login of this.queued) {
      if (!first && this.gapMs) await new Promise((r) => setTimeout(r, this.gapMs));
      first = false;
      try {
        const changed = await this.fetchOne(login);
        this.failedAt.delete(login);
        if (changed) this.emit('change');
      } catch (err) {
        this.failedAt.set(login, this.now());
        // Ein vorhandenes älteres Bild bleibt in Gebrauch
        this.emit('log', `Profilbild ${login}: ${err instanceof Error ? err.message : String(err)}`);
        this.scheduleRetry();
      }
      this.queued.delete(login);
    }
  }

  /** Fehlgeschlagene Bilder nach RETRY_MS noch einmal versuchen. */
  private scheduleRetry(): void {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.ensure([...this.failedAt.keys()]);
    }, RETRY_MS + 1000);
    this.retryTimer.unref?.();
  }

  private async fetchOne(login: string): Promise<boolean> {
    const fetcher = this.fetcher!;
    // 1) Adresse des Profilbilds über decapi.me – öffentlich, ohne Twitch-Zugangsdaten
    const res = await fetcher(`https://decapi.me/twitch/avatar/${encodeURIComponent(login)}`, {
      signal: AbortSignal.timeout(10_000),
    });
    const text = (await res.text()).trim();
    if (!res.ok || !CDN_IMAGE.test(text)) {
      throw new Error(/not found/i.test(text) ? 'Twitch-Kanal nicht gefunden' : 'kein Profilbild gefunden');
    }
    const prev = this.index[login];
    if (prev && prev.source === text && existsSync(join(this.dir, prev.file))) {
      // Unverändert: nur den Prüfzeitpunkt merken, die Bild-Version (Cache) bleibt
      this.index[login] = { ...prev, checkedAt: this.now() };
      this.save();
      return false;
    }
    // 2) Bild selbst laden
    const img = await fetcher(text, { signal: AbortSignal.timeout(15_000) });
    const type = img.headers.get('content-type') ?? '';
    if (!img.ok || !type.startsWith('image/')) throw new Error(`Bild nicht ladbar (HTTP ${img.status})`);
    const buf = Buffer.from(await img.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_BYTES) throw new Error('Bild leer oder zu groß');
    const ext = (CDN_IMAGE.exec(text)![1] ?? 'png').toLowerCase().replace('jpeg', 'jpg');
    const file = `${login}.${ext}`;
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, file), buf);
    this.index[login] = { file, fetchedAt: this.now(), checkedAt: this.now(), source: text };
    this.save();
    this.emit('log', `Profilbild von ${login} geladen`);
    return true;
  }

  private save(): void {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, 'index.json'), JSON.stringify(this.index, null, 2));
  }
}
