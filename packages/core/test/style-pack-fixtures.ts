import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { StylePackManifest } from '../src/style-pack/types.ts';

/** The three example packs of the format, by file name (`health-cpol`, `combo-pop`, `hit-error-game`). */
export function examplePack(name: string): StylePackManifest {
  const file = fileURLToPath(new URL(`fixtures/style-packs/${name}.json`, import.meta.url));
  return JSON.parse(readFileSync(file, 'utf8')) as StylePackManifest;
}

export const EXAMPLE_PACKS = ['health-cpol', 'combo-pop', 'hit-error-game'] as const;

/** The smallest sound pack: a text element showing the score. */
export function minimalPack(): Record<string, unknown> {
  return {
    format: 'osu-replay-director/style',
    formatVersion: 1,
    id: 'test:score.plain',
    type: 'score',
    name: 'Plain score',
    version: '1.0.0',
    author: 'tester',
    license: 'CC0-1.0',
    box: { width: 300, height: 80, resize: 'scale' },
    place: { x: 10, y: 10 },
    root: [{ type: 'text', text: '{thousands(score)}', x: 0, y: 40, size: 40 }],
  };
}
