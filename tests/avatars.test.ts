import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AvatarStore, twitchLogin, type Fetcher } from '../server/core/avatars';
import { withAvatars, type BoardData } from '../web/src/formats/board';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

function fakeTwitch(known: Record<string, string>) {
  const calls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    calls.push(url);
    const m = /decapi\.me\/twitch\/avatar\/(.+)$/.exec(url);
    if (m) {
      const img = known[m[1]];
      return new Response(img ?? `User not found: ${m[1]}`, { status: 200 });
    }
    if (Object.values(known).includes(url)) {
      return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
    }
    return new Response('nope', { status: 404 });
  };
  return { fetcher, calls };
}

describe('Twitch-Kanalnamen', () => {
  it('erkennt Namen, Links und @-Schreibweise', () => {
    expect(twitchLogin('Elee')).toBe('elee');
    expect(twitchLogin(' https://www.twitch.tv/Benji64/videos ')).toBe('benji64');
    expect(twitchLogin('@DWhatever')).toBe('dwhatever');
    expect(twitchLogin('Dävid')).toBeNull();
    expect(twitchLogin('ab')).toBeNull();
    expect(twitchLogin(undefined)).toBeNull();
  });
});

describe('Profilbilder', () => {
  const url = 'https://static-cdn.jtvnw.net/jtv_user_pictures/abc-profile_image-300x300.png';

  it('lädt das Bild einmal, legt es ab und liefert eine Adresse mit Version', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ueb-av-'));
    const { fetcher, calls } = fakeTwitch({ elee: url });
    const store = new AvatarStore(dir, fetcher, Date.now, 0);
    let changes = 0;
    store.on('change', () => changes++);

    expect(store.url('elee')).toBeNull();
    store.ensure(['elee']);
    await store.settled();
    expect(changes).toBe(1);
    expect(store.url('elee')).toMatch(/^\/avatars\/elee\?v=/);
    const file = store.file('Elee')!;
    expect(file.mime).toBe('image/png');
    expect(readFileSync(file.path)).toEqual(PNG);

    // Frisch geladen: kein zweiter Abruf
    store.ensure(['elee']);
    await store.settled();
    expect(calls.length).toBe(2);

    // Nach einem Neustart ist das Bild noch da
    expect(new AvatarStore(dir, null).url('elee')).toBe(store.url('elee'));
  });

  it('meldet unbekannte Kanäle und versucht es nicht sofort wieder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ueb-av-'));
    const { fetcher, calls } = fakeTwitch({});
    const store = new AvatarStore(dir, fetcher, Date.now, 0);
    const logs: string[] = [];
    store.on('log', (t: string) => logs.push(t));
    store.ensure(['niemand']);
    await store.settled();
    expect(logs[0]).toContain('nicht gefunden');
    store.ensure(['niemand']);
    await store.settled();
    expect(calls.length).toBe(1);
    expect(store.url('niemand')).toBeNull();
  });

  it('lädt mehrere Kanäle nacheinander, nie gleichzeitig', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ueb-av-'));
    const known: Record<string, string> = {};
    for (const l of ['aaa', 'bbb', 'ccc']) known[l] = url.replace('abc', l);
    const { fetcher } = fakeTwitch(known);
    let open = 0;
    let maxOpen = 0;
    const slow: Fetcher = async (u, init) => {
      maxOpen = Math.max(maxOpen, ++open);
      await new Promise((r) => setTimeout(r, 5));
      open--;
      return fetcher(u, init);
    };
    const store = new AvatarStore(dir, slow, Date.now, 0);
    store.ensure(['aaa', 'bbb']);
    store.ensure(['ccc']);
    await store.settled();
    expect(maxOpen).toBe(1);
    expect(['aaa', 'bbb', 'ccc'].every((l) => store.url(l))).toBe(true);
  });

  it('lädt ohne Netz (Tests) gar nichts', () => {
    const store = new AvatarStore(mkdtempSync(join(tmpdir(), 'ueb-av-')), null);
    store.ensure(['elee']);
    expect(store.url('elee')).toBeNull();
  });
});

describe('Tabelle mit Profilbildern', () => {
  it('hängt die Bilder der Feeds an die Zeilen', () => {
    const data: BoardData = {
      title: 'Tabelle',
      valueLabel: 'Beste Zeit',
      columns: [],
      rows: [
        { feedId: 'r01', rank: 1, name: 'Elee', value: '–', detail: '', active: false, cells: {} },
        { feedId: 'r02', rank: 2, name: 'Benji', value: '–', detail: '', active: false, cells: {} },
      ],
    };
    const out = withAvatars(data, [
      { id: 'r01', avatar: '/avatars/elee?v=1' },
      { id: 'r02', avatar: null },
    ])!;
    expect(out.rows.map((r) => r.avatar)).toEqual(['/avatars/elee?v=1', null]);
    expect(withAvatars(data, [{ id: 'r01', avatar: null }])).toBe(data);
  });
});
