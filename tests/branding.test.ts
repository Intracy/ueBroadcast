import { describe, expect, it } from 'vitest';
import { logoSpot } from '../shared/logoSpot';
import { DEFAULT_LAYOUTS } from '../server/core/layouts';
import { validateProductionConfig, ConfigError } from '../server/core/config';
import type { Rect } from '../shared/host';

const layout = (id: string) => DEFAULT_LAYOUTS.find((l) => l.id === id)!;
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('logoSpot', () => {
  it('setzt das Logo in die Lücke neben der letzten Reihe des Rasters „Alle“', () => {
    const slots = layout('grid').slots;
    const spot = logoSpot(slots)!;
    expect(spot).not.toBeNull();
    for (const s of slots) expect(overlaps(spot, s)).toBe(false);
    expect(spot.w * 1920).toBeGreaterThan(300);
  });

  it('findet in „Duell“ und „Haupt + 3“ Platz, in „Einzel“ und „4er“ nicht', () => {
    expect(logoSpot(layout('duo').slots)).not.toBeNull();
    expect(logoSpot(layout('featured').slots)).not.toBeNull();
    expect(logoSpot(layout('single').slots)).toBeNull();
    expect(logoSpot(layout('quad').slots)).toBeNull();
  });

  it('weicht belegten Flächen wie dem Tabellen-Band aus und hält das Seitenverhältnis', () => {
    const band: Rect = { x: 0, y: 0.76, w: 1, h: 0.24 };
    expect(logoSpot([...layout('featured').slots, band])).toBeNull();
    const spot = logoSpot(layout('duo').slots, { aspect: 2 })!;
    expect((spot.w * 1920) / (spot.h * 1080)).toBeCloseTo(2, 3);
  });

  it('setzt das Logo auf Wunsch mittig in die freie Fläche', () => {
    // Duell: frei sind ein Streifen oben (0–0,2) und unten (0,7–1); das Logo steht mittig im unteren
    const spot = logoSpot(layout('duo').slots, { centerInArea: true, padding: 0.2 })!;
    expect(spot.x + spot.w / 2).toBeCloseTo(0.5, 2);
    const cy = spot.y + spot.h / 2;
    expect(Math.abs(cy - 0.85) < 0.02 || Math.abs(cy - 0.1) < 0.02).toBe(true);
  });

  it('rückt zur bevorzugten Lage', () => {
    const right = logoSpot([], { prefer: { x: 0.95, y: 0.95 }, preferWeight: 300, maxWidth: 200 })!;
    expect(right.x + right.w).toBeGreaterThan(0.85);
    expect(right.y + right.h).toBeGreaterThan(0.85);
  });
});

describe('branding in der Produktion', () => {
  const base = { id: 'p', name: 'P', format: 'multicam', feeds: [] };
  it('nimmt Logos und Pausentext an', () => {
    const c = validateProductionConfig({ ...base, branding: { logo: '/branding/x.webp', pauseText: 'gleich' } }, 't');
    expect(c.branding?.logo).toBe('/branding/x.webp');
  });
  it('lehnt falsche Werte ab', () => {
    expect(() => validateProductionConfig({ ...base, branding: 'logo.png' }, 't')).toThrow(ConfigError);
    expect(() => validateProductionConfig({ ...base, branding: { logo: 5 } }, 't')).toThrow(ConfigError);
  });
});
