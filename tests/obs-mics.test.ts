/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import type { AddressInfo } from 'node:net';
import { ObsController, MIC_SCENE, micInputName } from '../server/obs/obsController';

// Minimaler obs-websocket-v5-Nachbau: Szenen, Quellen, Szenen-Elemente, Stummschaltung
function fakeObs() {
  const scenes = new Map<
    string,
    Array<{ sceneItemId: number; sourceName: string; enabled: boolean; transform: any }>
  >();
  const inputs = new Map<string, { kind: string; settings: any; muted: boolean }>();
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
        inputs.set(d.inputName, { kind: d.inputKind, settings: d.inputSettings, muted: false });
        const id = nextId++;
        scenes
          .get(d.sceneName)!
          .push({ sceneItemId: id, sourceName: d.inputName, enabled: d.sceneItemEnabled ?? true, transform: {} });
        return { sceneItemId: id };
      }
      case 'GetSceneItemList':
        return { sceneItems: scenes.get(d.sceneName)!.map((i, k) => ({ ...i, sceneItemIndex: k })) };
      case 'CreateSceneItem': {
        const id = nextId++;
        scenes
          .get(d.sceneName)!
          .push({ sceneItemId: id, sourceName: d.sourceName, enabled: d.sceneItemEnabled ?? true, transform: {} });
        return { sceneItemId: id };
      }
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
      case 'GetInputSettings':
        return { inputSettings: inputs.get(d.inputName)!.settings };
      case 'SetInputSettings':
        Object.assign(inputs.get(d.inputName)!.settings, d.inputSettings);
        return {};
      case 'SetInputMute':
        inputs.get(d.inputName)!.muted = d.inputMuted;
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
  return { wss, scenes, inputs };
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
    expect(fake.inputs.get(micInputName('r1'))).toMatchObject({
      kind: 'browser_source',
      muted: true,
      settings: { reroute_audio: true },
    });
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
    expect(fake.inputs.get(micInputName('r1'))!.muted).toBe(true);
    expect(fake.inputs.get(micInputName('r2'))!.muted).toBe(false);
    // Zweites Einrichten legt nichts doppelt an
    await obs.setup();
    expect(fake.scenes.get(MIC_SCENE)!.length).toBe(2);
    expect(fake.scenes.get('ueB Programm A')!.filter((i) => i.sourceName === MIC_SCENE).length).toBe(1);
    await obs.stop?.();
    fake.wss.close();
  });
});
