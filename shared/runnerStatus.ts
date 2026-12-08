// Statusseite: Ist jeder Runner vollständig verbunden? Ampel je Verbindung.

/** ok = grün, bad = rot, wait = wird noch geprüft, off = nicht eingerichtet */
export type CheckState = 'ok' | 'bad' | 'wait' | 'off';

export interface Check {
  state: CheckState;
  /** Kurztext unter dem Knopf */
  text: string;
}

/** Relay meldet sich alle 3–5 s; nach so langer Stille gilt es als getrennt */
export const RELAY_STALE_MS = 20_000;

/** Wie lange eine VDO.Ninja-Verbindung „wird geprüft“ zeigt, bevor sie rot wird */
export const VDO_GRACE_MS = 15_000;

export function relayCheck(
  relay: { at: number; livesplit: boolean } | null,
  serverNow: number,
  hasCode: boolean,
): Check {
  if (!hasCode && !relay) return { state: 'off', text: 'Relay-Adresse fehlt' };
  if (!relay) return { state: 'bad', text: 'noch nie gemeldet' };
  const age = serverNow - relay.at;
  if (age > RELAY_STALE_MS) return { state: 'bad', text: `seit ${ago(age)} still` };
  if (!relay.livesplit) return { state: 'bad', text: 'LiveSplit fehlt' };
  return { state: 'ok', text: 'meldet Splits' };
}

export type ProbeState = { connected: boolean; since: number; everConnected: boolean };

export function vdoCheck(configured: boolean, probe: ProbeState | undefined, now: number): Check {
  if (!configured) return { state: 'off', text: 'kein Link' };
  if (!probe) return { state: 'wait', text: 'prüft …' };
  if (probe.connected) return { state: 'ok', text: 'empfängt' };
  if (!probe.everConnected && now - probe.since < VDO_GRACE_MS) return { state: 'wait', text: 'prüft …' };
  return { state: 'bad', text: probe.everConnected ? `getrennt seit ${ago(now - probe.since)}` : 'nichts empfangen' };
}

/** 45000 → „45 s“, 200000 → „3 min“ */
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min`;
  return `${Math.round(m / 60)} h`;
}
