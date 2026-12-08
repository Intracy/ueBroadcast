// Split-Relay von außen: Runner melden ihren LiveSplit-Stand über einen eigenen Port,
// der nur Split-Daten annimmt – die Regie selbst bleibt im Heimnetz.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { join } from 'node:path';
import { DATA_DIR } from './config';

const SECRET_FILE = () => join(DATA_DIR, 'relay-secret.txt');

/** Geheimnis für die Runner-Codes: UEB_RELAY_TOKEN, sonst einmal erzeugt und in data/ gespeichert. */
export function relaySecret(configured: string | null, file = SECRET_FILE()): string {
  if (configured) return configured;
  try {
    if (existsSync(file)) {
      const s = readFileSync(file, 'utf8').trim();
      if (s) return s;
    }
    mkdirSync(DATA_DIR, { recursive: true });
    const s = randomBytes(24).toString('base64url');
    writeFileSync(file, s, { mode: 0o600 });
    return s;
  } catch {
    // ohne Schreibrechte: nur für diese Laufzeit
    return randomBytes(24).toString('base64url');
  }
}

/** Persönlicher Schlüssel eines Runners – nur für seinen eigenen Feed gültig. */
export function feedToken(secret: string, feedId: string): string {
  return createHmac('sha256', secret).update(`feed:${feedId}`).digest('base64url').slice(0, 22);
}

/** Prüft einen Schlüssel ohne Zeitunterschiede je nach Treffer. */
export function tokenMatches(secret: string, feedId: string, token: string | null | undefined): boolean {
  if (!token) return false;
  const want = Buffer.from(feedToken(secret, feedId));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Code, den der Runner einmal ins Relay-Programm einfügt: Adresse + Feed + Schlüssel. */
export function relayCode(publicUrl: string, secret: string, feedId: string): string {
  return `${publicUrl.replace(/\/$/, '')}/run/${encodeURIComponent(feedId)}?t=${feedToken(secret, feedId)}`;
}

async function readJson(req: IncomingMessage, limit = 16_384): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Error('zu groß');
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

/**
 * Eigener kleiner Server nur für Split-Daten: `POST /run/<feed>?t=<schlüssel>` (oder Header `x-ueb-token`).
 * Alles andere beantwortet er mit 404 – Regie, Overlay und API sind darüber nicht erreichbar.
 */
export function createRelayServer(opts: {
  secret: () => string;
  ingest: (feedId: string, data: unknown) => void;
  knownFeed: (feedId: string) => boolean;
}): Server {
  return createServer(async (req, res) => {
    const send = (status: number, body: object) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url ?? '/', 'http://relay');
      if (req.method === 'GET' && url.pathname === '/') return send(200, { ok: true, service: 'ueBroadcast Relay' });
      const m = url.pathname.match(/^\/run\/([^/]+)$/);
      if (!m || req.method !== 'POST') return send(404, { error: 'Unbekannt' });
      const feedId = decodeURIComponent(m[1]);
      const token = url.searchParams.get('t') ?? (req.headers['x-ueb-token'] as string | undefined);
      if (!tokenMatches(opts.secret(), feedId, token)) return send(401, { error: 'Code ungültig' });
      if (!opts.knownFeed(feedId)) return send(404, { error: 'Runner gehört nicht zur aktiven Produktion' });
      opts.ingest(feedId, await readJson(req));
      return send(200, { ok: true });
    } catch (err) {
      return send(400, { error: err instanceof Error ? err.message : 'Fehler' });
    }
  });
}
