/**
 * What was saved before the skin of a clip's mod icons existed is read as it was and not written
 * with it: no clip of an upgraded project has a `skinId`, a layout preset of that time has no
 * skin name in its tracks, and every stored clip is drawn as before (text badges).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  readLayoutPresetJson,
  resolveThumbnailStyle,
  upgradeStoredProject,
} from '../src/index.ts';
import type { ThumbnailDesign } from '../src/index.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';

const read = (name: string): unknown =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`./fixtures/v0.2.2/${name}`, import.meta.url)), 'utf-8'),
  );

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

const PROJECTS = [
  'project-two-leaderboards.json',
  'project-leaderboard-on-second-track.json',
  'project-no-leaderboard.json',
  'project-filtered-by-replay-mods.json',
  'project-game-sound-levels.json',
  'project-stored-by-0-1-0.json',
];

const upgrade = (project: unknown, from: number): Json =>
  upgradeStoredProject(project, from, {
    styles: BUILTIN_STYLES,
    accent: CLASSIC_THEME.accent,
    auto: null,
  }) as Json;

const styledClips = (project: Json): Json[] =>
  (project.timeline.video as Json[]).flatMap((track) =>
    (track.clips as Json[]).filter((clip) => clip.kind === 'element' || clip.kind === 'scene'),
  );

describe('a project saved before mod icons had a skin', () => {
  for (const name of PROJECTS) {
    for (const from of [1, 2]) {
      it(`${name} (stored as format ${from}) is not given a skin on any clip`, () => {
        const upgraded = upgrade(read(name), from);
        const clips = styledClips(upgraded);
        for (const clip of clips) expect(Object.hasOwn(clip, 'skinId'), clip.id).toBe(false);
        expect(JSON.stringify(upgraded)).not.toContain('modIcons');
      });

      it(`${name} (stored as format ${from}) keeps its thumbnail and card looks without a skin or Mods size`, () => {
        const upgraded = upgrade(read(name), from);
        expect(Object.hasOwn(upgraded.thumbnail.options, 'modsSize')).toBe(false);
        expect(JSON.stringify(upgraded.thumbnail)).not.toContain('skinId');
        expect(JSON.stringify(upgraded.thumbnail)).not.toContain('skinName');
        expect(JSON.stringify(upgraded.scenes)).not.toContain('skin');
        // Drawn as before: the mods row at the height it had (52).
        const drawn = resolveThumbnailStyle(upgraded.thumbnail as ThumbnailDesign, BUILTIN_STYLES);
        expect(drawn.design.options.modsSize).toBe(52);
      });
    }
  }
});

describe('a layout preset saved before mod icons had a skin', () => {
  it('has no skin name in its tracks after it is read', () => {
    const result = readLayoutPresetJson(JSON.stringify(read('layout-preset.json')));
    if (!('layoutPreset' in result)) throw new Error('not read');
    const saved = JSON.stringify(result.layoutPreset.parts.tracks);
    expect(saved).not.toContain('skinName');
    expect(saved).not.toContain('"skinId"');
  });

  it('has no skin name in its cards and no Mods size or skin in its thumbnail', () => {
    const result = readLayoutPresetJson(JSON.stringify(read('layout-preset.json')));
    if (!('layoutPreset' in result)) throw new Error('not read');
    const { scenes, thumb } = result.layoutPreset.parts;
    expect(JSON.stringify(scenes)).not.toContain('skin');
    expect(JSON.stringify(thumb)).not.toContain('skin');
    expect(JSON.stringify(thumb)).not.toContain('modsSize');
  });
});
