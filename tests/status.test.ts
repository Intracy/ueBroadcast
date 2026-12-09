import { describe, expect, it } from 'vitest';
import { ago, relayCheck, vdoCheck } from '../shared/runnerStatus';
import { probeUrl, runnerPackage, vdoLinks } from '../shared/vdoNinja';

describe('Statusseite', () => {
  const now = 1_000_000;

  it('Relay: grün nur bei frischer Meldung mit LiveSplit', () => {
    expect(relayCheck(null, now, false).state).toBe('off');
    expect(relayCheck(null, now, true)).toEqual({ state: 'bad', text: 'noch nie gemeldet' });
    expect(relayCheck({ at: now - 3000, livesplit: true }, now, true).state).toBe('ok');
    expect(relayCheck({ at: now - 3000, livesplit: false }, now, true)).toEqual({
      state: 'bad',
      text: 'LiveSplit fehlt',
    });
    expect(relayCheck({ at: now - 60_000, livesplit: true }, now, true)).toEqual({
      state: 'bad',
      text: 'seit 60 s still',
    });
  });

  it('VDO.Ninja: erst prüfen, dann rot oder grün', () => {
    expect(vdoCheck(false, undefined, now).state).toBe('off');
    expect(vdoCheck(true, { connected: false, since: now - 5000, everConnected: false }, now).state).toBe('wait');
    expect(vdoCheck(true, { connected: false, since: now - 20_000, everConnected: false }, now).text).toBe(
      'nichts empfangen',
    );
    expect(vdoCheck(true, { connected: true, since: now, everConnected: true }, now).state).toBe('ok');
    expect(vdoCheck(true, { connected: false, since: now - 1000, everConnected: true }, now)).toEqual({
      state: 'bad',
      text: 'getrennt seit 1 s',
    });
  });

  it('Prüf-Link holt weder Bild noch Ton', () => {
    expect(probeUrl('ue-r01-abc_mic')).toBe('https://vdo.ninja/?view=ue-r01-abc_mic&novideo&noaudio&cleanoutput');
  });

  it('Runner-Paket enthält beide Links und den Code', () => {
    const text = runnerPackage('Elee', vdoLinks('ue-r07-x', 'Elee'), 'https://relay/run/r07?t=1');
    expect(text).toContain('push=ue-r07-x&');
    expect(text).toContain('push=ue-r07-x_mic');
    expect(text).toContain('https://relay/run/r07?t=1');
    expect(ago(200_000)).toBe('3 min');
  });
});

describe('Offline-Bilder', () => {
  it('wählt automatisch nach Name oder Twitch-Kanal, sonst nach Einstellung', async () => {
    const { offlineImageFor } = await import('../shared/offlineImages');
    expect(offlineImageFor('', ['Dävid', 'derumlautmann'])).toBe('/offline/daevid.webp');
    expect(offlineImageFor(undefined, ['Gutelaunetyp'])).toBe('/offline/gtl.webp');
    expect(offlineImageFor('', ['Unbekannt'])).toBeNull();
    expect(offlineImageFor('huebi', ['Dävid'])).toBe('/offline/huebi.webp');
    expect(offlineImageFor('none', ['Dävid'])).toBeNull();
  });
});

describe('Adresse der Overlays für OBS', () => {
  it('nimmt die Netzwerkadresse, wenn OBS auf einem anderen Rechner läuft', async () => {
    const { publicUrlForObs } = await import('../server/core/publicUrl');
    const ips = ['10.8.0.3', '192.168.0.42'];
    expect(publicUrlForObs('http://localhost:4400', 'ws://192.168.0.185:4455', ips)).toBe('http://192.168.0.42:4400');
    expect(publicUrlForObs('http://localhost:4400', 'ws://localhost:4455', ips)).toBe('http://localhost:4400');
    expect(publicUrlForObs('http://mac.local:4400', 'ws://192.168.0.185:4455', ips)).toBe('http://mac.local:4400');
    expect(publicUrlForObs('http://localhost:4400', null, ips)).toBe('http://localhost:4400');
  });
});
