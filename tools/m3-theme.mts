// Erzeugt die Material-3-Farbrollen der Regie (hell + dunkel) als CSS-Variablen.
//
//   npm install --no-save @material/material-color-utilities@0.4.0
//   npx tsx tools/m3-theme.mts
//
// Ausgabe: web/src/theme/tokens.css. Schema „Tonal Spot“ aus einer Seed-Farbe, dazu Broadcast-Farben
// (Programm = Rot, Vorschau = Grün, Warnung = Bernstein) als „Custom Colors“ – bewusst nicht an die
// Seed-Farbe angeglichen, damit Tally-Rot und -Grün eindeutig bleiben.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  Hct,
  SchemeTonalSpot,
  argbFromHex,
  customColor,
  hexFromArgb,
  type DynamicScheme,
} from '@material/material-color-utilities';

const SEED = '#2F5FD0';
const CUSTOM = [
  { name: 'program', hex: '#E5383B', blend: false },
  { name: 'preview', hex: '#23A55A', blend: false },
  { name: 'warning', hex: '#F2B63D', blend: false },
];

const ROLES = [
  'primary',
  'onPrimary',
  'primaryContainer',
  'onPrimaryContainer',
  'secondary',
  'onSecondary',
  'secondaryContainer',
  'onSecondaryContainer',
  'tertiary',
  'onTertiary',
  'tertiaryContainer',
  'onTertiaryContainer',
  'error',
  'onError',
  'errorContainer',
  'onErrorContainer',
  'surface',
  'onSurface',
  'surfaceVariant',
  'onSurfaceVariant',
  'surfaceDim',
  'surfaceBright',
  'surfaceContainerLowest',
  'surfaceContainerLow',
  'surfaceContainer',
  'surfaceContainerHigh',
  'surfaceContainerHighest',
  'outline',
  'outlineVariant',
  'inverseSurface',
  'inverseOnSurface',
  'inversePrimary',
  'scrim',
  'shadow',
] as const;

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function block(scheme: DynamicScheme, dark: boolean): string {
  const lines: string[] = [];
  for (const role of ROLES) {
    const argb = (scheme as unknown as Record<string, number>)[role];
    lines.push(`  --md-sys-color-${kebab(role)}: ${hexFromArgb(argb)};`);
  }
  for (const c of CUSTOM) {
    const group = customColor(argbFromHex(SEED), { name: c.name, value: argbFromHex(c.hex), blend: c.blend });
    const g = dark ? group.dark : group.light;
    lines.push(`  --md-custom-${c.name}: ${hexFromArgb(g.color)};`);
    lines.push(`  --md-custom-on-${c.name}: ${hexFromArgb(g.onColor)};`);
    lines.push(`  --md-custom-${c.name}-container: ${hexFromArgb(g.colorContainer)};`);
    lines.push(`  --md-custom-on-${c.name}-container: ${hexFromArgb(g.onColorContainer)};`);
  }
  return lines.join('\n');
}

const source = Hct.fromInt(argbFromHex(SEED));
const light = block(new SchemeTonalSpot(source, false, 0), false);
const dark = block(new SchemeTonalSpot(source, true, 0), true);

const css = `/* Material-3-Farbrollen – erzeugt von tools/m3-theme.mts (Seed ${SEED}, Tonal Spot). Nicht von Hand ändern. */

/* Hell */
:root,
:root[data-theme='light'] {
${light}
}

/* Dunkel: Standard der Regie; „System“ folgt der Einstellung des Rechners */
:root[data-theme='dark'] {
${dark}
}

@media (prefers-color-scheme: dark) {
  :root[data-theme='system'] {
${dark.replace(/^ {2}/gm, '    ')}
  }
}
`;

const out = resolve(import.meta.dirname, '..', 'web', 'src', 'theme', 'tokens.css');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, css);
console.log(`geschrieben: ${out}`);
