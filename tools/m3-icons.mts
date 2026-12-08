// Übernimmt die benötigten Material Symbols (Rounded, Gewicht 400) als Pfaddaten in web/src/theme/icons.ts –
// so lädt die Regie keine Icon-Schrift aus dem Netz und bündelt nur, was sie nutzt.
//
//   npm install --no-save @material-symbols/svg-400@0.49.0
//   npx tsx tools/m3-icons.mts
//
// Neues Icon: Namen unten ergänzen (Namen wie auf https://fonts.google.com/icons) und Skript erneut ausführen.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

export const ICONS = [
  // Navigation und Kopfleiste
  'live_tv',
  'video_library',
  'settings',
  'dark_mode',
  'light_mode',
  'brightness_auto',
  'videocam',
  'videocam_off',
  'dns',
  'cloud_off',
  'smart_toy',
  'science',
  'fiber_manual_record',
  // Aktionen
  'play_arrow',
  'arrow_back',
  'leaderboard',
  'check',
  'close',
  'add',
  'remove',
  'refresh',
  'save',
  'undo',
  'content_copy',
  'delete',
  'link',
  'open_in_new',
  'bookmark_add',
  'visibility',
  'visibility_off',
  'keyboard_arrow_down',
  'drag_indicator',
  // Meldungen und Bereiche
  'error',
  'warning',
  'info',
  'check_circle',
  'notifications',
  'radar',
  'mic',
  'mic_off',
  'record_voice_over',
  'sports_esports',
  'tune',
  'grid_view',
  'person',
  'hourglass_empty',
] as const;

const require = createRequire(import.meta.url);
const dir = join(dirname(require.resolve('@material-symbols/svg-400/package.json')), 'rounded');
const pathOf = (file: string) => {
  const svg = readFileSync(join(dir, file), 'utf8');
  const m = svg.match(/<path d="([^"]+)"/);
  if (!m) throw new Error(`Kein Pfad in ${file}`);
  return m[1];
};

const entries = ICONS.map((name) => {
  const outline = pathOf(`${name}.svg`);
  const fill = pathOf(`${name}-fill.svg`);
  return `  ${name}: [${JSON.stringify(outline)}, ${JSON.stringify(fill)}],`;
});

const ts = `// Material Symbols (Rounded, 400) – erzeugt von tools/m3-icons.mts. Nicht von Hand ändern.
// Quelle: https://github.com/google/material-design-icons (Apache-2.0)
// Je Icon: [umrandet, gefüllt]; viewBox "0 -960 960 960".
export const ICON_PATHS = {
${entries.join('\n')}
} as const;

export type IconName = keyof typeof ICON_PATHS;
`;

const out = resolve(import.meta.dirname, '..', 'web', 'src', 'theme', 'icons.ts');
writeFileSync(out, ts);
console.log(`geschrieben: ${out} (${ICONS.length} Icons)`);
