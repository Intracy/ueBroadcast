// OBS-Preset: eine fertige Szenensammlung zum Importieren (Szenensammlung → Importieren).
// Enthält dieselben Szenen und Quellen, die „OBS einrichten“ per WebSocket anlegt.
import { randomUUID } from 'node:crypto';
import {
  BACKGROUND_INPUT,
  MIC_SCENE,
  OVERLAY_INPUT,
  SCENE_A,
  SCENE_B,
  feedInputName,
  micInputName,
  type ObsSetupSpec,
} from './obsController';

interface Source {
  name: string;
  uuid: string;
  id: string;
  versioned_id: string;
  settings: Record<string, unknown>;
  volume?: number;
  muted?: boolean;
  [key: string]: unknown;
}

const W = 1920;
const H = 1080;
const dbToMul = (db: number) => Math.round(10 ** (db / 20) * 1000) / 1000;

function source(name: string, id: string, settings: Record<string, unknown>, extra: Partial<Source> = {}): Source {
  return {
    name,
    uuid: randomUUID(),
    id,
    versioned_id: id === 'browser_source' ? 'browser_source' : id,
    settings,
    mixers: 255,
    sync: 0,
    flags: 0,
    volume: 1,
    balance: 0.5,
    enabled: true,
    muted: false,
    'push-to-mute': false,
    'push-to-mute-delay': 0,
    'push-to-talk': false,
    'push-to-talk-delay': 0,
    hotkeys: {},
    deinterlace_mode: 0,
    deinterlace_field_order: 0,
    monitoring_type: 0,
    private_settings: {},
    ...extra,
  };
}

interface ItemOpts {
  visible?: boolean;
  x?: number;
  y?: number;
  /** Auf die ganze Leinwand einpassen */
  fit?: boolean;
}

function item(src: Source, id: number, o: ItemOpts = {}) {
  return {
    name: src.name,
    source_uuid: src.uuid,
    visible: o.visible ?? true,
    locked: false,
    rot: 0,
    pos: { x: o.x ?? 0, y: o.y ?? 0 },
    scale: { x: 1, y: 1 },
    align: 5,
    bounds_type: o.fit ? 2 : 0,
    bounds_align: 0,
    bounds: { x: o.fit ? W : 0, y: o.fit ? H : 0 },
    crop_left: 0,
    crop_top: 0,
    crop_right: 0,
    crop_bottom: 0,
    id,
    group_item_backup: false,
    scale_filter: 'disable',
    blend_method: 'default',
    blend_type: 'normal',
    show_transition: { duration: 0 },
    hide_transition: { duration: 0 },
    private_settings: {},
  };
}

function scene(name: string, items: Array<{ src: Source; o?: ItemOpts }>): Source {
  return source(name, 'scene', {
    id_counter: items.length,
    custom_size: false,
    items: items.map((x, i) => item(x.src, i + 1, x.o)),
  });
}

/** Szenensammlung für OBS 30+ als JSON. */
export function buildObsPreset(
  spec: ObsSetupSpec,
  opts: { name?: string; gameDb: number; micDb: number },
): Record<string, unknown> {
  const sources: Source[] = [];
  const browser = (name: string, url: string, w: number, h: number, extra: Partial<Source> = {}) =>
    source(
      name,
      'browser_source',
      { url, width: w, height: h, reroute_audio: true, shutdown: false, restart_when_active: false },
      extra,
    );

  const background = spec.backgroundUrl ? browser(BACKGROUND_INPUT, spec.backgroundUrl, W, H) : null;
  const overlay = browser(OVERLAY_INPUT, spec.overlayUrl, W, H);
  const feeds = spec.feeds
    .filter((f) => f.source)
    .map((f) =>
      f.source!.kind === 'media'
        ? source(
            feedInputName(f.id),
            'ffmpeg_source',
            {
              input: f.source!.url,
              is_local_file: false,
              restart_on_activate: false,
              close_when_inactive: false,
              hw_decode: true,
              buffering_mb: 2,
              reconnect_delay_sec: 2,
            },
            { volume: dbToMul(opts.gameDb) },
          )
        : browser(feedInputName(f.id), f.source!.url, 1280, 720, { volume: dbToMul(opts.gameDb) }),
    );
  const mics = spec.feeds
    .filter((f) => f.micUrl)
    .map((f) => browser(micInputName(f.id), f.micUrl!, 320, 180, { volume: dbToMul(opts.micDb), muted: true }));
  const micScene = mics.length
    ? scene(
        MIC_SCENE,
        mics.map((src) => ({ src })),
      )
    : null;
  // Kommentar-Szene: in einer neuen Sammlung leer angelegt – Kamera(s) darin selbst einfügen
  const commentaryName = spec.commentaryScene?.trim() || null;
  const commentary = commentaryName ? scene(commentaryName, []) : null;

  const program = (name: string) =>
    scene(name, [
      ...(background ? [{ src: background, o: { visible: true } }] : []),
      ...feeds.map((src) => ({ src, o: { visible: false, fit: true } })),
      ...(micScene ? [{ src: micScene, o: { visible: true, x: W + 200 } }] : []),
      ...(commentary ? [{ src: commentary, o: { visible: false, fit: true } }] : []),
      { src: overlay, o: { visible: true } },
    ]);
  const a = program(SCENE_A);
  const b = program(SCENE_B);

  sources.push(...(background ? [background] : []), overlay, ...feeds, ...mics);
  if (micScene) sources.push(micScene);
  if (commentary) sources.push(commentary);
  sources.push(a, b);

  return {
    name: opts.name ?? 'ueBroadcast',
    current_scene: SCENE_A,
    current_program_scene: SCENE_A,
    scene_order: [a, b, ...(commentary ? [commentary] : []), ...(micScene ? [micScene] : [])].map((s) => ({
      name: s.name,
    })),
    sources,
    groups: [],
    quick_transitions: [],
    transitions: [],
    saved_projectors: [],
    current_transition: 'Cut',
    transition_duration: 300,
    preview_locked: false,
    scaling_enabled: false,
    scaling_level: 0,
    scaling_off_x: 0,
    scaling_off_y: 0,
    modules: {},
    resolution: { x: W, y: H },
    version: 2,
  };
}
