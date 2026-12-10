/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import type { AddressInfo } from 'node:net';
import { ObsController, DUCK_FILTER, MIC_SCENE, micInputName } from '../server/obs/obsController';

// Minimaler obs-websocket-v5-Nachbau: Szenen, Quellen, Szenen-Elemente, Stummschaltung
function fakeObs() {
  const scenes = new Map<
    string,
    Array<{ sceneItemId: number; sourceName: string; enabled: boolean; transform: any }>
  >();
  const inputs = new Map<
    string,
    { kind: string; settings: any; muted: boolean; volumeDb?: number; tracks: Record<string, boolean> }
  >();
  const filters = new Map<string, { kind: string; settings: any; enabled: boolean }>();
  let nextId = 1;
  scenes.set('Szene', []);
  let program = 'Szene';
  const handle = (type: string, d: any = {}): any => {
    switch (type) {
      case 'GetVideoSettings':
        return { baseWidth: 1920, baseHeight: 1080 };
      case 'GetStudioModeEnabled':
        return { studioModeEnabled: false };
      case 'GetCurrentProgramScene':
        return { sceneName: program, currentProgramSceneName: program };
      case 'SetCurrentProgramScene':
        program = d.sceneName;
        return {};
      case 'GetSceneList':
        return { scenes: [...scenes.keys()].map((sceneName) => ({ sceneName })) };
      case 'CreateScene':
        scenes.set(d.sceneName, []);
        return {};
      case 'GetInputList':
        return { inputs: [...inputs].map(([inputName, i]) => ({ inputName, inputKind: i.kind })) };
      case 'CreateInput': {
        inputs.set(d.inputName, {
          kind: d.inputKind,
          settings: d.inputSettings,
          muted: false,
          tracks: { '1': true, '2': true, '3': false, '4': false, '5': false, '6': false },
        });
        const id = nextId++;
        scenes
          .get(d.sceneName)!
          .push({ sceneItemId: id, sourceName: d.inputName, enabled: d.sceneItemEnabled ?? true, transform: {} });
        return { sceneItemId: id };
      }
      case 'GetSceneItemList':
        return {
          sceneItems: scenes.get(d.sceneName)!.map((i, k) => ({
            ...i,
            sceneItemIndex: k,
            inputKind: inputs.get(i.sourceName)?.kind ?? null,
          })),
        };
      case 'CreateSceneItem': {
        const id = nextId++;
        scenes
          .get(d.sceneName)!
          .push({ sceneItemId: id, sourceName: d.sourceName, enabled: d.sceneItemEnabled ?? true, transform: {} });
        return { sceneItemId: id };
      }
      case 'GetSceneItemId': {
        const it = scenes.get(d.sceneName)?.find((i) => i.sourceName === d.sourceName);
        if (!it) throw new Error('kein Element');
        return { sceneItemId: it.sceneItemId };
      }
      case 'GetSceneItemTransform':
        return {
          sceneItemTransform: {
            ...scenes.get(d.sceneName)!.find((i) => i.sceneItemId === d.sceneItemId)!.transform,
            width: 1,
            height: 1,
          },
        };
      case 'SetSceneItemEnabled':
        scenes.get(d.sceneName)!.find((i) => i.sceneItemId === d.sceneItemId)!.enabled = d.sceneItemEnabled;
        return {};
      case 'SetSceneItemTransform':
        Object.assign(
          scenes.get(d.sceneName)!.find((i) => i.sceneItemId === d.sceneItemId)!.transform,
          d.sceneItemTransform,
        );
        return {};
      case 'SetSceneItemIndex': {
        const list = scenes.get(d.sceneName)!;
        const i = list.findIndex((x) => x.sceneItemId === d.sceneItemId);
        const [it] = list.splice(i, 1);
        list.splice(d.sceneItemIndex, 0, it);
        return {};
      }
      case 'GetInputSettings': {
        const i = inputs.get(d.inputName);
        if (!i) throw new Error('keine Quelle');
        return { inputKind: i.kind, inputSettings: i.settings };
      }
      case 'SetInputSettings':
        Object.assign(inputs.get(d.inputName)!.settings, d.inputSettings);
        return {};
      case 'SetInputMute':
        inputs.get(d.inputName)!.muted = d.inputMuted;
        return {};
      case 'GetInputAudioTracks':
        return { inputAudioTracks: { ...inputs.get(d.inputName)!.tracks } };
      case 'SetInputAudioTracks':
        Object.assign(inputs.get(d.inputName)!.tracks, d.inputAudioTracks);
        return {};
      case 'SetInputVolume':
        inputs.get(d.inputName)!.volumeDb = d.inputVolumeDb;
        return {};
      case 'GetSourceFilter': {
        const f = filters.get(`${d.sourceName}|${d.filterName}`);
        if (!f) throw new Error('kein Filter');
        return { filterKind: f.kind, filterSettings: f.settings, filterEnabled: f.enabled };
      }
      case 'CreateSourceFilter':
        filters.set(`${d.sourceName}|${d.filterName}`, {
          kind: d.filterKind,
          settings: d.filterSettings,
          enabled: true,
        });
        return {};
      case 'SetSourceFilterSettings':
        Object.assign(filters.get(`${d.sourceName}|${d.filterName}`)!.settings, d.filterSettings);
        return {};
      case 'SetSourceFilterEnabled':
        filters.get(`${d.sourceName}|${d.filterName}`)!.enabled = d.filterEnabled;
        return {};
      case 'PressInputPropertiesButton':
        return {};
      case 'GetVirtualCamStatus':
        return { outputActive: false };
      case 'StartVirtualCam':
        return {};
      default:
        throw new Error(`unbekannt: ${type}`);
    }
  };
  const wss = new WebSocketServer({ port: 0 });
  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ op: 0, d: { obsWebSocketVersion: '5.5.0', rpcVersion: 1 } }));
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      if (m.op === 1) return ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
      const run = (r: any) => {
        try {
          return {
            requestType: r.requestType,
            requestId: r.requestId,
            requestStatus: { result: true, code: 100 },
            responseData: handle(r.requestType, r.requestData),
          };
        } catch (e: any) {
          return {
            requestType: r.requestType,
            requestId: r.requestId,
            requestStatus: { result: false, code: 600, comment: e.message },
          };
        }
      };
      if (m.op === 6) ws.send(JSON.stringify({ op: 7, d: run(m.d) }));
      if (m.op === 8)
        ws.send(JSON.stringify({ op: 9, d: { requestId: m.d.requestId, results: m.d.requests.map(run) } }));
    });
  });
  const addInput = (sceneName: string, inputName: string, kind: string) => {
    inputs.set(inputName, { kind, settings: {}, muted: false, tracks: { '1': true } });
    scenes.get(sceneName)!.push({ sceneItemId: nextId++, sourceName: inputName, enabled: true, transform: {} });
  };
  return { wss, scenes, inputs, filters, addInput, program: () => program };
}

describe('OBS: Runner-Mikros', () => {
  it('legt Mikro-Szene und -Quellen an und schaltet sie über Stummschaltung', async () => {
    const fake = fakeObs();
    await new Promise((r) => fake.wss.once('listening', r));
    const port = (fake.wss.address() as AddressInfo).port;
    const obs = new ObsController(`ws://127.0.0.1:${port}`);
    obs.setSpec({
      feeds: [
        {
          id: 'r1',
          label: 'Eins',
          source: { kind: 'browser', url: 'https://vdo.ninja/?view=a' },
          micUrl: 'https://vdo.ninja/?view=a_mic&novideo',
        },
        {
          id: 'r2',
          label: 'Zwei',
          source: { kind: 'browser', url: 'https://vdo.ninja/?view=b' },
          micUrl: 'https://vdo.ninja/?view=b_mic&novideo',
        },
        { id: 'r3', label: 'Drei', source: { kind: 'browser', url: 'https://vdo.ninja/?view=c' } },
      ],
      overlayUrl: 'http://x/overlay.html?view=program',
      backgroundUrl: 'http://x/overlay.html?view=background',
      extraSources: [],
    });
    obs.start();
    for (let i = 0; i < 50 && !obs.status.connected; i++) await new Promise((r) => setTimeout(r, 50));
    expect(obs.status.connected).toBe(true);
    const notes = await obs.setup();
    expect(notes).toContain(`Szene „${MIC_SCENE}“ angelegt`);
    expect(fake.scenes.get(MIC_SCENE)!.map((i) => i.sourceName)).toEqual([micInputName('r1'), micInputName('r2')]);
    // Still = auf keiner Audiospur, aber nicht stumm: So meldet OBS weiter den Pegel
    expect(fake.inputs.get(micInputName('r1'))).toMatchObject({
      kind: 'browser_source',
      muted: false,
      settings: { reroute_audio: true },
    });
    expect(Object.values(fake.inputs.get(micInputName('r1'))!.tracks).some(Boolean)).toBe(false);
    expect(fake.inputs.has(micInputName('r3'))).toBe(false);
    for (const scene of ['ueB Programm A', 'ueB Programm B']) {
      const item = fake.scenes.get(scene)!.find((i) => i.sourceName === MIC_SCENE)!;
      expect(item.enabled).toBe(true);
      expect(item.transform.positionX).toBeGreaterThan(1920);
      // Hintergrund ganz unten, Overlay ganz oben
      expect(fake.scenes.get(scene)![0].sourceName).toBe('ueB Hintergrund');
      expect(fake.scenes.get(scene)!.at(-1)!.sourceName).toBe('ueB Overlay');
    }
    await obs.setMics(new Set(['r2']));
    expect(fake.inputs.get(micInputName('r1'))!.muted).toBe(false);
    expect(Object.values(fake.inputs.get(micInputName('r1'))!.tracks).some(Boolean)).toBe(false);
    expect(fake.inputs.get(micInputName('r2'))!.muted).toBe(false);
    // Beim Öffnen kommen die Spuren zurück, die die Quelle in OBS hatte
    expect(fake.inputs.get(micInputName('r2'))!.tracks).toEqual({
      '1': true,
      '2': true,
      '3': false,
      '4': false,
      '5': false,
      '6': false,
    });
    // Zweites Einrichten legt nichts doppelt an
    await obs.setup();
    expect(fake.scenes.get(MIC_SCENE)!.length).toBe(2);
    expect(fake.scenes.get('ueB Programm A')!.filter((i) => i.sourceName === MIC_SCENE).length).toBe(1);
    await obs.stop?.();
    fake.wss.close();
  });
});

describe('OBS einrichten: robust und als Preset', () => {
  it('richtet den Rest ein, wenn ein Schritt scheitert, und meldet ihn', async () => {
    const fake = fakeObs();
    await new Promise((r) => fake.wss.once('listening', r));
    const port = (fake.wss.address() as AddressInfo).port;
    const obs = new ObsController(`ws://127.0.0.1:${port}`);
    obs.setSpec({
      feeds: [
        // Medienquelle: der Nachbau kennt RemoveInput nicht – ohne Link ist sie einfach offline
        { id: 'r1', label: 'Eins', source: { kind: 'browser', url: 'https://vdo.ninja/?view=a' } },
        { id: 'r2', label: 'Ohne Link' },
      ],
      overlayUrl: 'http://x/overlay.html?view=program',
      extraSources: ['Gibt es nicht'],
      commentaryScene: 'Kommentar',
    });
    obs.start();
    for (let i = 0; i < 50 && !obs.status.connected; i++) await new Promise((r) => setTimeout(r, 50));
    const notes = await obs.setup();
    expect(notes.join(' ')).toContain('Zusatzquelle „Gibt es nicht“ nicht in OBS gefunden');
    expect(obs.status.setupDone).toBe(true);
    expect(fake.inputs.has('ueB Feed r2')).toBe(false);
    await obs.stop?.();
    fake.wss.close();
  });

  it('leert Quellen von Runnern ohne Link (offline statt altem Test-Video)', async () => {
    const fake = fakeObs();
    await new Promise((r) => fake.wss.once('listening', r));
    const port = (fake.wss.address() as AddressInfo).port;
    const obs = new ObsController(`ws://127.0.0.1:${port}`);
    fake.addInput('Szene', 'ueB Feed r1', 'browser_source');
    fake.inputs.get('ueB Feed r1')!.settings = { url: 'https://youtube.com/watch?v=test' };
    fake.addInput('Szene', 'ueB Mikro r1', 'browser_source');
    fake.inputs.get('ueB Mikro r1')!.settings = { url: 'https://vdo.ninja/?view=alt' };
    obs.setSpec({
      feeds: [{ id: 'r1', label: 'Ohne Link' }],
      overlayUrl: 'http://x/overlay.html?view=program',
      extraSources: [],
    });
    obs.start();
    for (let i = 0; i < 50 && !obs.status.connected; i++) await new Promise((r) => setTimeout(r, 50));
    await obs.setup();
    expect(fake.inputs.get('ueB Feed r1')!.settings.url).toBe('about:blank');
    expect(fake.inputs.get('ueB Mikro r1')!.settings.url).toBe('about:blank');
    await obs.stop?.();
    fake.wss.close();
  });

  it('baut eine Szenensammlung mit Programm-Szenen, Feeds, Mikros und Overlay', async () => {
    const { buildObsPreset } = await import('../server/obs/preset');
    const p = buildObsPreset(
      {
        feeds: [
          {
            id: 'r1',
            label: 'Eins',
            source: { kind: 'browser', url: 'https://vdo.ninja/?view=a&cleanoutput' },
            micUrl: 'https://vdo.ninja/?view=a_mic&novideo',
          },
          { id: 'r2', label: 'Ohne Link' },
        ],
        overlayUrl: 'http://mac:4400/overlay.html?view=program',
        backgroundUrl: 'http://mac:4400/overlay.html?view=background',
        extraSources: [],
        commentaryScene: 'Kommentar',
      },
      { gameDb: -14, micDb: -10 },
    ) as { sources: Array<{ name: string; uuid: string; id: string; settings: any; volume: number; muted: boolean }> };
    const byName = new Map(p.sources.map((s) => [s.name, s]));
    expect(byName.get('ueB Feed r1')).toMatchObject({ id: 'browser_source', volume: 0.2 });
    expect(byName.has('ueB Feed r2')).toBe(false);
    expect(byName.get('ueB Mikro r1')).toMatchObject({ muted: true, volume: 0.316 });
    const a = byName.get('ueB Programm A')!;
    const names = a.settings.items.map((i: any) => i.name);
    expect(names[0]).toBe('ueB Hintergrund');
    expect(names.at(-1)).toBe('ueB Overlay');
    expect(names).toContain('Kommentar');
    // Elemente verweisen auf vorhandene Quellen
    const uuids = new Set(p.sources.map((s) => s.uuid));
    for (const it of a.settings.items) expect(uuids.has(it.source_uuid)).toBe(true);
  });
});

describe('OBS: Kommentar-Szene läuft dauerhaft', () => {
  it('bleibt in beiden Programm-Szenen eingeschaltet und wird außerhalb des Bilds geparkt', async () => {
    const fake = fakeObs();
    fake.scenes.set('Kommentar', []);
    await new Promise((r) => fake.wss.once('listening', r));
    const port = (fake.wss.address() as AddressInfo).port;
    const obs = new ObsController(`ws://127.0.0.1:${port}`);
    obs.setSpec({
      feeds: [{ id: 'r1', label: 'Eins', source: { kind: 'browser', url: 'https://vdo.ninja/?view=a' } }],
      overlayUrl: 'http://x/overlay.html?view=program',
      backgroundUrl: 'http://x/overlay.html?view=background',
      extraSources: [],
      commentaryScene: 'Kommentar',
    });
    obs.start();
    for (let i = 0; i < 50 && !obs.status.connected; i++) await new Promise((r) => setTimeout(r, 50));
    await obs.setup();
    const item = (scene: string) => fake.scenes.get(scene)!.find((i) => i.sourceName === 'Kommentar')!;
    // Gleich beim Einrichten eingeschaltet
    expect(item('ueB Programm A').enabled).toBe(true);
    expect(item('ueB Programm B').enabled).toBe(true);

    const single = { id: 'single', name: 'Einzel', slots: [{ id: 'main', x: 0, y: 0, w: 1, h: 1 }] } as any;
    const comp = { layoutId: 'single', slots: { main: 'r1' } } as any;
    // Kommentar aus: eingeschaltet, aber rechts neben der 1920er-Leinwand
    await obs.applyProgram(single, comp, null);
    const off = item(fake.program());
    expect(off.enabled).toBe(true);
    expect(off.transform.positionX).toBeGreaterThanOrEqual(1920);
    // Kommentar an (Bild-im-Bild unten rechts): an seinem Platz im Bild
    await obs.applyProgram(single, comp, { x: 0.7, y: 0.65, w: 0.28, h: 0.3 });
    const on = item(fake.program());
    expect(on.enabled).toBe(true);
    expect(on.transform.positionX).toBe(Math.round(0.7 * 1920));
    expect(on.transform.boundsWidth).toBe(Math.round(0.28 * 1920));
    // Und wieder aus: geparkt, nicht ausgeschaltet
    await obs.applyProgram(single, comp, null);
    expect(item(fake.program())).toMatchObject({ enabled: true });
    expect(item(fake.program()).transform.positionX).toBeGreaterThanOrEqual(1920);
    obs.stop();
    fake.wss.close();
  });
});

describe('OBS: Quellen nur in einem Layout', () => {
  it('zeigt den Chat nur in „Haupt + 1“ und übernimmt ihn in die andere Programm-Szene', async () => {
    const fake = fakeObs();
    await new Promise((r) => fake.wss.once('listening', r));
    const port = (fake.wss.address() as AddressInfo).port;
    const obs = new ObsController(`ws://127.0.0.1:${port}`);
    obs.setSpec({
      feeds: [{ id: 'r1', label: 'Eins', source: { kind: 'browser', url: 'https://vdo.ninja/?view=a' } }],
      overlayUrl: 'http://x/overlay.html?view=program',
      extraSources: [],
      layoutSources: ['Chat'],
    });
    obs.start();
    for (let i = 0; i < 50 && !obs.status.connected; i++) await new Promise((r) => setTimeout(r, 50));
    await obs.setup();
    // Chat von Hand nur in Programm B gelegt
    fake.addInput('ueB Programm B', 'Chat', 'browser_source');
    Object.assign(fake.scenes.get('ueB Programm B')!.at(-1)!.transform, {
      positionX: 1500,
      positionY: 20,
      scaleX: 0.5,
    });
    const chat = (scene: string) => fake.scenes.get(scene)!.find((i) => i.sourceName === 'Chat');
    const haupt1 = {
      id: 'featured1',
      name: 'Haupt + 1',
      slots: [{ id: 'main', x: 0, y: 0, w: 0.75, h: 0.75 }],
      obsSources: ['Chat'],
    } as any;
    const single = { id: 'single', name: 'Einzel', slots: [{ id: 'main', x: 0, y: 0, w: 1, h: 1 }] } as any;
    const comp = (layoutId: string) => ({ layoutId, slots: { main: 'r1' } }) as any;

    await obs.applyProgram(haupt1, comp('featured1'), null);
    const shown = chat(fake.program())!;
    expect(shown.enabled).toBe(true);
    expect(shown.transform).toMatchObject({ positionX: 1500, positionY: 20, scaleX: 0.5 });
    expect(shown.transform.width).toBeUndefined();
    // Ganz oben, über dem Overlay
    expect(fake.scenes.get(fake.program())!.at(-1)!.sourceName).toBe('Chat');

    await obs.applyProgram(single, comp('single'), null);
    expect(chat(fake.program())!.enabled).toBe(false);
    await obs.applyProgram(haupt1, comp('featured1'), null);
    expect(chat(fake.program())!.enabled).toBe(true);
    obs.stop();
    fake.wss.close();
  });
});

describe('OBS: Kommentar-Ton', () => {
  it('ist nur im Programm hörbar und drückt dann Spielton und Runner-Mikros herunter', async () => {
    const fake = fakeObs();
    fake.scenes.set('Kommentar', []);
    fake.addInput('Kommentar', 'Kamera', 'av_capture_input_v2');
    fake.addInput('Kommentar', 'Kommentar-Mikro', 'coreaudio_input_capture');
    await new Promise((r) => fake.wss.once('listening', r));
    const port = (fake.wss.address() as AddressInfo).port;
    const obs = new ObsController(`ws://127.0.0.1:${port}`);
    obs.setSpec({
      feeds: [
        {
          id: 'r1',
          label: 'Eins',
          source: { kind: 'browser', url: 'https://vdo.ninja/?view=a' },
          micUrl: 'https://vdo.ninja/?view=a_mic&novideo',
        },
      ],
      overlayUrl: 'http://x/overlay.html?view=program',
      backgroundUrl: 'http://x/overlay.html?view=background',
      extraSources: [],
      commentaryScene: 'Kommentar',
    });
    obs.start();
    for (let i = 0; i < 50 && !obs.status.connected; i++) await new Promise((r) => setTimeout(r, 50));
    await obs.setup();

    // Kommentar im Programm: Mikro offen mit Pegel, Kamera unberührt, Ducking auf Spielton und Runner-Mikro
    const found = await obs.setCommentaryAudio(true, { db: -2, duck: true });
    expect(found).toEqual(['Kommentar-Mikro']);
    expect(fake.inputs.get('Kommentar-Mikro')).toMatchObject({ muted: false, volumeDb: -2 });
    expect(fake.inputs.get('Kamera')!.volumeDb).toBeUndefined();
    for (const src of ['ueB Feed r1', micInputName('r1')]) {
      const f = fake.filters.get(`${src}|${DUCK_FILTER}`)!;
      expect(f.kind).toBe('compressor_filter');
      expect(f.settings.sidechain_source).toBe('Kommentar-Mikro');
      expect(f.enabled).toBe(true);
    }

    // Kommentar nicht im Programm: stumm, Ducking aus
    await obs.setCommentaryAudio(false, { db: -2, duck: true });
    expect(fake.inputs.get('Kommentar-Mikro')!.muted).toBe(true);
    expect(fake.filters.get(`ueB Feed r1|${DUCK_FILTER}`)!.enabled).toBe(false);

    // Ducking abgeschaltet: Kommentar hörbar, Spielton bleibt unangetastet
    await obs.setCommentaryAudio(true, { db: 0, duck: false });
    expect(fake.inputs.get('Kommentar-Mikro')).toMatchObject({ muted: false, volumeDb: 0 });
    expect(fake.filters.get(`ueB Feed r1|${DUCK_FILTER}`)!.enabled).toBe(false);
    await obs.stop();
    fake.wss.close();
  });
});

describe('OBS: Kommentar-Kamera füllt die Szene', () => {
  it('setzt die einzige Bildquelle der Kommentar-Szene auf volle Leinwand, Ton bleibt unberührt', async () => {
    const fake = fakeObs();
    fake.scenes.set('Kommentar', []);
    fake.addInput('Kommentar', 'Kamera', 'av_capture_input_v2');
    fake.addInput('Kommentar', 'Mikro', 'coreaudio_input_capture');
    await new Promise((r) => fake.wss.once('listening', r));
    const port = (fake.wss.address() as AddressInfo).port;
    const obs = new ObsController(`ws://127.0.0.1:${port}`);
    obs.setSpec({
      feeds: [{ id: 'r1', label: 'Eins', source: { kind: 'browser', url: 'https://vdo.ninja/?view=a' } }],
      overlayUrl: 'http://x/overlay.html?view=program',
      backgroundUrl: 'http://x/overlay.html?view=background',
      extraSources: [],
      commentaryScene: 'Kommentar',
    });
    obs.start();
    for (let i = 0; i < 50 && !obs.status.connected; i++) await new Promise((r) => setTimeout(r, 50));
    await obs.setup();
    const cam = fake.scenes.get('Kommentar')!.find((i) => i.sourceName === 'Kamera')!;
    expect(cam.transform).toMatchObject({
      positionX: 0,
      positionY: 0,
      boundsType: 'OBS_BOUNDS_SCALE_INNER',
      boundsWidth: 1920,
      boundsHeight: 1080,
    });
    const mic = fake.scenes.get('Kommentar')!.find((i) => i.sourceName === 'Mikro')!;
    expect(mic.transform).toEqual({});
    // Zweite Bildquelle (eigener Aufbau): nichts anfassen
    fake.addInput('Kommentar', 'Logo', 'image_source');
    expect(await obs.fitCommentaryCamera('Kommentar')).toBeNull();
    obs.stop();
    fake.wss.close();
  });
});
