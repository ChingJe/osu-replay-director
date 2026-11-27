import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HEALTH_AVATAR } from '../src/style-packs/builtin/health-avatar.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';

/**
 * The three example packs of the format, by name: `health-avatar` is the application's own
 * health bar with the avatar (the one source of it), `combo-pop` and `hit-error-game` are files
 * of the fixtures.
 */
export function examplePack(name: string): StylePackManifest {
  if (name === 'health-avatar') return structuredClone(HEALTH_AVATAR);
  const file = fileURLToPath(new URL(`fixtures/style-packs/${name}.json`, import.meta.url));
  return JSON.parse(readFileSync(file, 'utf8')) as StylePackManifest;
}

export const EXAMPLE_PACKS = ['health-avatar', 'combo-pop', 'hit-error-game'] as const;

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
