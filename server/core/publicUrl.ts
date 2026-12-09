import { networkInterfaces } from 'node:os';

const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|0\.0\.0\.0)$/i;

/** IPv4-Adressen dieses Rechners (ohne Loopback) */
export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  }
  return out;
}

/**
 * Adresse, unter der OBS die Overlays lädt. Läuft OBS auf einem anderen Rechner, kann es mit
 * „localhost“ nichts anfangen – dann die eigene Netzwerkadresse nehmen, möglichst im selben Netz wie OBS.
 */
export function publicUrlForObs(publicUrl: string, obsUrl: string | null, addresses = lanAddresses()): string {
  let pub: URL;
  let obsHost = '';
  try {
    pub = new URL(publicUrl);
    obsHost = obsUrl ? new URL(obsUrl).hostname : '';
  } catch {
    return publicUrl;
  }
  if (!LOCAL.test(pub.hostname) || !obsHost || LOCAL.test(obsHost) || !addresses.length) return publicUrl;
  const prefix = obsHost.split('.').slice(0, 3).join('.');
  const ip = addresses.find((a) => a.startsWith(`${prefix}.`)) ?? addresses[0];
  pub.hostname = ip;
  return pub.toString().replace(/\/$/, '');
}
