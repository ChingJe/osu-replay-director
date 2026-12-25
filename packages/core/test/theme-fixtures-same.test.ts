// The samples saved by released versions (and the format 2 samples) are read with the themes they
// had before a theme could be edited item by item: a digest of every theme found in them, after
// the upgrade a version 1 file gets, is the one recorded from the code before that change. Nothing is
// written back.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, CLASSIC_THEME, upgradeStoredProject } from '../src/index.ts';

const read = (path: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${path}`, import.meta.url)), 'utf-8'));

/**
 * Every theme (an object with a `baseId`) inside `value`, in the order found, but the thumbnail's:
 * the upgrade writes what the thumbnail's style drew with into its theme (its own test is
 * `thumbnail-upgrade-before.test.ts`), so that theme is not what it was.
 */
function themesIn(value: unknown, found: unknown[] = []): unknown[] {
  if (Array.isArray(value)) for (const entry of value) themesIn(entry, found);
  else if (typeof value === 'object' && value !== null) {
    if ('baseId' in value && 'colours' in value) found.push(value);
    else {
      for (const [key, entry] of Object.entries(value)) {
        if (key !== 'thumbnail' && key !== 'thumb') themesIn(entry, found);
      }
    }
  }
  return found;
}

const digest = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

const upgraded = (path: string): unknown =>
  upgradeStoredProject(read(path), 1, {
    styles: BUILTIN_STYLES,
    accent: CLASSIC_THEME.accent,
    auto: null,
  });

/**
 * What the themes of each sample digested to before the change (the thumbnail's left out): the
 * number found and their digest. The upgrade gives a failure effect none, so the version 1 sample
 * that has one has one theme fewer.
 */
const RECORDED: Readonly<Record<string, readonly [number, string]>> = {
  'v0.2.2/project-filtered-by-replay-mods.json': [20, '5d5322ef550b9d62'],
  'v0.2.2/project-game-sound-levels.json': [19, 'a30730f6e639062b'],
  'v0.2.2/project-leaderboard-on-second-track.json': [21, '44420f8bced87e25'],
  'v0.2.2/project-no-leaderboard.json': [19, 'a30730f6e639062b'],
  'v0.2.2/project-stored-by-0-1-0.json': [20, '5d5322ef550b9d62'],
  'v0.2.2/project-two-leaderboards.json': [21, '44420f8bced87e25'],
  'v1-hand-made/project-style-pack.json': [21, '44420f8bced87e25'],
  'format-2/project.json': [23, '92192f503f8177ea'],
  'format-2/layout-preset.json': [19, 'd1bf455e0152e86d'],
  'v0.2.2/layout-preset.json': [1, 'fd85e0bb4174a15e'],
};

describe('the themes of the released samples', () => {
  it('are what they were: version 1 projects after their upgrade, the rest as they are read', () => {
    const found: Record<string, [number, string]> = {};
    for (const name of Object.keys(RECORDED)) {
      const asRead = name.includes('project-') ? upgraded(name) : read(name);
      const themes = themesIn(asRead);
      found[name] = [themes.length, digest(themes)];
    }
    expect(found).toEqual(RECORDED);
  });
});
