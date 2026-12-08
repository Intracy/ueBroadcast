import { describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openMics } from '../shared/mics';
import { newStreamId, streamIdOf, vdoLinks } from '../shared/vdoNinja';
import { createRelayServer, feedToken, relayCode, relaySecret, tokenMatches } from '../server/core/relay';
import { DEFAULT_LAYOUTS } from '../server/core/layouts';
import { Production } from '../server/core/production';
import { ObsController } from '../server/obs/obsController';
import { TwitchClient } from '../server/integrations/twitch';
import { sm64Format } from '../server/formats/sm64';
import type { ProductionConfig } from '../server/core/config';

const layout = (id: string) => DEFAULT_LAYOUTS.find((l) => l.id === id)!;
const comp = (id: string, feeds: string[]) => ({
  layoutId: id,
  slots: Object.fromEntries(layout(id).slots.map((s, i) => [s.id, feeds[i] ?? null])),
});
const all = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];

describe('Runner-Ton (Automatik)', () => {
  it('macht in Einzel und Duell die gezeigten Runner hörbar', () => {
    expect([...openMics(layout('single'), comp('single', ['r3']), all, new Map())]).toEqual(['r3']);
    expect(openMics(layout('duo'), comp('duo', ['r1', 'r2']), all, new Map())).toEqual(new Set(['r1', 'r2']));
  });

  it('lässt in Szenen mit mehr Kacheln und im Kommentar-Vollbild alle stumm', () => {
    expect(openMics(layout('featured'), comp('featured', ['r1', 'r2', 'r3', 'r4']), all, new Map()).size).toBe(0);
    expect(openMics(layout('quad'), comp('quad', ['r1', 'r2', 'r3', 'r4']), all, new Map()).size).toBe(0);
    const full = { ...comp('single', ['r1']), host: { mode: 'full' as const, corner: 'br' as const } };
    expect(openMics(layout('single'), full, all, new Map()).size).toBe(0);
  });

  it('„An“ gilt, solange der Runner im Bild ist, „Aus“ immer', () => {
    const modes = new Map([
      ['r1', 'off' as const],
      ['r3', 'on' as const],
      ['r5', 'on' as const],
    ]);
    expect(openMics(layout('duo'), comp('duo', ['r1', 'r2']), all, modes)).toEqual(new Set(['r2']));
    expect(openMics(layout('quad'), comp('quad', ['r1', 'r2', 'r3', 'r4']), all, modes)).toEqual(new Set(['r3']));
  });
});

describe('VDO.Ninja-Links', () => {
  it('baut Sende- und Empfangslinks für Bild und Mikro aus einer Stream-ID', () => {
    const l = vdoLinks('ue-r01-abc234', 'Huebi');
    expect(l.gameView).toBe('https://vdo.ninja/?view=ue-r01-abc234&proaudio&videobitrate=4000');
    expect(l.micView).toBe('https://vdo.ninja/?view=ue-r01-abc234_mic&novideo');
    expect(l.gamePush).toContain('push=ue-r01-abc234&');
    expect(l.gamePush).toContain('label=Huebi%20Spiel');
    expect(l.micPush).toContain('push=ue-r01-abc234_mic&');
    expect(l.micPush).toContain('videodevice=0');
  });

  it('liest die Stream-ID aus Empfangslinks und erzeugt neue IDs', () => {
    expect(streamIdOf('https://vdo.ninja/?view=ue-r01-abc234&proaudio')).toBe('ue-r01-abc234');
    expect(streamIdOf('https://vdo.ninja/?view=ue-r01-abc234_mic&novideo')).toBe('ue-r01-abc234');
    expect(streamIdOf('https://www.youtube.com/watch?v=x')).toBeNull();
    expect(newStreamId('r07', () => 0)).toBe('ue-r07-aaaaaa');
    expect(newStreamId('r07')).toMatch(/^ue-r07-[a-z2-9]{6}$/);
  });
});

describe('Split-Relay mit persönlichen Codes', () => {
  it('erzeugt je Runner einen eigenen Schlüssel, der nur für ihn gilt', () => {
    const secret = 'geheim';
    expect(feedToken(secret, 'r01')).not.toBe(feedToken(secret, 'r02'));
    expect(tokenMatches(secret, 'r01', feedToken(secret, 'r01'))).toBe(true);
    expect(tokenMatches(secret, 'r02', feedToken(secret, 'r01'))).toBe(false);
    expect(tokenMatches(secret, 'r01', undefined)).toBe(false);
    expect(relayCode('https://mac.ts.net/', secret, 'r01')).toBe(
      `https://mac.ts.net/run/r01?t=${feedToken(secret, 'r01')}`,
    );
  });

  it('merkt sich ein erzeugtes Geheimnis', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ueb-relay-')), 'secret.txt');
    const a = relaySecret(null, file);
    expect(relaySecret(null, file)).toBe(a);
    expect(relaySecret('eigenes', file)).toBe('eigenes');
  });

  it('nimmt am Relay-Port nur gültige Split-Daten an', async () => {
    const got: Array<[string, unknown]> = [];
    const server = createRelayServer({
      secret: () => 'geheim',
      knownFeed: (id) => id === 'r01',
      ingest: (id, data) => got.push([id, data]),
    });
    await new Promise<void>((r) => server.listen(0, r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = (path: string, body: unknown = { phase: 'Running', splitIndex: 2, currentMs: 1000 }) =>
      fetch(base + path, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.status);
    try {
      expect(await post(`/run/r01?t=${feedToken('geheim', 'r01')}`)).toBe(200);
      expect(await post('/run/r01?t=falsch')).toBe(401);
      expect(await post(`/run/r02?t=${feedToken('geheim', 'r02')}`)).toBe(404);
      expect(await post(`/api/action?t=${feedToken('geheim', 'r01')}`)).toBe(404);
      expect((await fetch(`${base}/`)).status).toBe(200);
      expect(got).toEqual([['r01', { phase: 'Running', splitIndex: 2, currentMs: 1000 }]]);
    } finally {
      server.close();
    }
  });
});

describe('Mikros in der Produktion', () => {
  const cfg: ProductionConfig = {
    id: 'mic',
    name: 'Mic',
    format: 'sm64-marathon',
    feeds: [
      { id: 'r1', label: 'Eins', mic: { url: 'https://vdo.ninja/?view=a_mic&novideo' } },
      { id: 'r2', label: 'Zwei', mic: { url: 'https://vdo.ninja/?view=b_mic&novideo' } },
      { id: 'r3', label: 'Drei' },
    ],
    simulation: { enabled: true, speed: 1 },
  };
  const make = () =>
    new Production(cfg, sm64Format, {
      obs: new ObsController(null),
      twitch: new TwitchClient(null),
      publicUrl: 'http://localhost:4400',
      persist: false,
    });

  it('zeigt den Mikro-Zustand je Runner und schaltet ihn um', async () => {
    const p = make();
    await p.handleAction('preview.layout', { layoutId: 'single' });
    await p.handleAction('preview.assign', { slotId: 'main', feedId: 'r1' });
    await p.handleAction('take', {});
    const mic = (id: string) => p.getState().feeds.find((f) => f.id === id)!.mic;
    expect(mic('r1')).toEqual({ mode: 'auto', open: true });
    expect(mic('r2')).toEqual({ mode: 'auto', open: false });
    expect(mic('r3')).toBeNull();
    await p.handleAction('mic', { feedId: 'r1', mode: 'off' });
    await p.handleAction('mic', { feedId: 'r2', mode: 'on' });
    expect(mic('r1')).toEqual({ mode: 'off', open: false });
    // „An“ wirkt erst, wenn r2 im Bild ist
    expect(mic('r2')).toEqual({ mode: 'on', open: false });
    await p.handleAction('mics.auto', {});
    expect(mic('r1')).toEqual({ mode: 'auto', open: true });
    // Spielton: im 4er erst stumm, per Knopf hörbar
    const game = (id: string) => p.getState().feeds.find((f) => f.id === id)!.game;
    expect(game('r1')).toEqual({ mode: 'auto', open: true });
    await p.handleAction('preview.layout', { layoutId: 'quad' });
    await p.handleAction('take', {});
    expect(game('r1')).toEqual({ mode: 'auto', open: false });
    await p.handleAction('game', { feedId: 'r1', mode: 'on' });
    expect(game('r1')).toEqual({ mode: 'on', open: true });
    await p.handleAction('audio.auto', {});
    expect(game('r1')).toEqual({ mode: 'auto', open: false });
    await expect(p.handleAction('mic', { feedId: 'r3', mode: 'on' })).rejects.toThrow(/kein Mikro/);
  });
});
