// VDO.Ninja-Links für Runner: je Runner zwei Verbindungen – Bild + Spielton und getrennt das Mikrofon.
// Der Runner bekommt die Sende-Links (push), die Regie spielt die Empfangs-Links (view) in OBS ab.

const BASE = 'https://vdo.ninja/';
/** Kennung der Mikro-Verbindung: Stream-ID des Spiels + dieser Zusatz */
export const MIC_SUFFIX = '_mic';

export interface VdoLinks {
  /** In OBS / Regie: Bild + Spielton */
  gameView: string;
  /** In OBS: nur Mikrofon */
  micView: string;
  /** Für den Runner: Bild (OBS Virtuelle Kamera) + Spielton (virtuelles Audiokabel) */
  gamePush: string;
  /** Für den Runner: nur Mikrofon */
  micPush: string;
}

const query = (params: Array<[string, string | null]>) =>
  params.map(([k, v]) => (v === null ? k : `${k}=${encodeURIComponent(v)}`)).join('&');

/** Neue, schwer zu erratende Stream-ID, z. B. „ue-r01-k3x9q2“. */
export function newStreamId(feedId: string, random: () => number = Math.random): string {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += chars[Math.floor(random() * chars.length)];
  return `ue-${feedId.replace(/[^a-z0-9]/gi, '').toLowerCase()}-${suffix}`;
}

/** Alle vier Links zu einer Stream-ID. */
export function vdoLinks(streamId: string, label: string): VdoLinks {
  const id = streamId.trim();
  const name = label.trim() || id;
  return {
    // proaudio: Stereo, hohe Bitrate, ohne Sprach-Filter – für Spielton richtig
    gameView: `${BASE}?${query([
      ['view', id],
      ['proaudio', null],
      ['videobitrate', '4000'],
    ])}`,
    micView: `${BASE}?${query([
      ['view', `${id}${MIC_SUFFIX}`],
      ['novideo', null],
    ])}`,
    gamePush: `${BASE}?${query([
      ['push', id],
      ['label', `${name} Spiel`],
      ['proaudio', null],
      ['quality', '1'],
    ])}`,
    // Mikro mit den üblichen Sprach-Filtern von VDO.Ninja (Rauschunterdrückung, Pegel), ohne Kamera
    micPush: `${BASE}?${query([
      ['push', `${id}${MIC_SUFFIX}`],
      ['label', `${name} Mikro`],
      ['videodevice', '0'],
    ])}`,
  };
}

/** Stream-ID aus einem VDO.Ninja-Empfangslink (`?view=…`), sonst null. Ohne Mikro-Zusatz. */
export function streamIdOf(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/(^|\.)vdo\.ninja$/i.test(u.hostname) && !/(^|\.)obs\.ninja$/i.test(u.hostname)) return null;
  const view = u.searchParams.get('view') ?? u.searchParams.get('v');
  if (!view) return null;
  const id = view.split(',')[0].trim();
  if (!id) return null;
  return id.endsWith(MIC_SUFFIX) ? id.slice(0, -MIC_SUFFIX.length) : id;
}

/** Download des Split-Relays für Windows (liegt im Repository unter runner/). */
export const RELAY_EXE_URL = 'https://github.com/Intracy/ueBroadcast/raw/main/runner/ueBroadcast-Split-Relay.exe';

/** Alles, was ein Runner bekommt, als Nachricht zum Weitergeben. */
/** Runner-Setup-Guide im öffentlichen Repo. */
export const RUNNER_GUIDE_URL = 'https://github.com/Intracy/uebroadcast/blob/main/docs/RUNNER-SETUP.md';

export function runnerPackage(name: string, links: VdoLinks | null, relayCode: string | null): string {
  const lines = [`70 Star Invitational – deine persönlichen Links, ${name}`, ''];
  if (links) {
    lines.push('1) Bild + Spielton (OBS Virtuelle Kamera + virtuelles Audiokabel):', links.gamePush, '');
    lines.push('2) Mikrofon (nur Ton):', links.micPush, '');
  }
  if (relayCode) lines.push('3) Relay-Code für LiveSplit (einmal ins Split-Relay einfügen):', relayCode, '');
  lines.push('Schritt-für-Schritt-Anleitung (OBS, Audiokabel, VDO.Ninja, LiveSplit):', RUNNER_GUIDE_URL, '');
  lines.push('Bitte nicht weitergeben – die Links sind nur für dich.');
  return lines.join('\n');
}

/**
 * Unsichtbarer Prüf-Link für die Statusseite: verbindet sich mit dem Stream, holt aber weder Bild noch Ton
 * (belastet die Leitung des Runners nicht) und meldet die Verbindung über die IFRAME-API.
 */
export function probeUrl(viewId: string): string {
  return `${BASE}?${query([
    ['view', viewId],
    ['novideo', null],
    ['noaudio', null],
    ['cleanoutput', null],
  ])}`;
}
