import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUNDLED_PRODUCTIONS_DIR, seedProductions } from '../server/core/config';

const tmp = () => mkdtempSync(join(tmpdir(), 'ueb-seed-'));

describe('seedProductions (Docker-Volume)', () => {
  it('kopiert die Beispiele in einen leeren Ordner', () => {
    const target = join(tmp(), 'productions');
    const copied = seedProductions(target);
    expect(copied).toContain('sm64-marathon.json');
    expect(readdirSync(target).sort()).toEqual(copied.sort());
  });

  it('lässt vorhandene Produktionen unangetastet', () => {
    const target = tmp();
    writeFileSync(join(target, 'eigene.json'), '{"x":1}');
    expect(seedProductions(target)).toEqual([]);
    expect(readdirSync(target)).toEqual(['eigene.json']);
    expect(readFileSync(join(target, 'eigene.json'), 'utf8')).toBe('{"x":1}');
  });

  it('tut nichts, wenn Ziel und Quelle derselbe Ordner sind', () => {
    expect(seedProductions(BUNDLED_PRODUCTIONS_DIR)).toEqual([]);
  });
});
