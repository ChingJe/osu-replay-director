/**
 * What upgrading a project and a layout preset of format version 1 does when a style pack is
 * installed. The files in `fixtures/v1-hand-made` are the sample files of 0.2.2 edited, with the first
 * leaderboard in the style of a pack and a later one in a built-in style that ranks differently:
 * the upgrade writes what the first leaderboard asked for into every clip, which it can only
 * read when it knows the pack's style.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  checkLayoutPreset,
  readLayoutPresetJson,
  registryWithPacks,
  upgradeLayoutPreset,
  upgradeStoredProject,
} from '../src/index.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';

const fixture = (folder: string, name: string): string =>
  readFileSync(fileURLToPath(new URL(`./fixtures/${folder}/${name}`, import.meta.url)), 'utf-8');

// The files are read from outside the types: a clip's fields are what the test looks at by name.
// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

/**
 * A leaderboard pack that declares what it ranks the play by (its order and its size), as a pack
 * that lists scores does: the sample board with those two parameters added.
 */
const manifest = JSON.parse(fixture('style-packs', 'follow-board.json')) as Json;
manifest.params.push(
  {
    key: 'order',
    kind: 'enum',
    label: 'Sort by',
    default: 'score',
    choices: [
      { value: 'pp', label: 'pp' },
      { value: 'score', label: 'Score' },
    ],
  },
  {
    key: 'boardSize',
    kind: 'enum',
    label: 'Leaderboard size',
    default: '100',
    choices: [
      { value: '50', label: '50' },
      { value: '100', label: '100' },
    ],
  },
);
const pack = validateStylePack(manifest, ['style.json']);
if (!pack.ok) throw new Error('the sample pack is not sound');
/** The application's styles and the sample pack's, as the page has them with the pack installed. */
const WITH_PACK = registryWithPacks(BUILTIN_STYLES, [
  packStyleDefinition(pack.pack.manifest, pack.pack.needs, 'a'.repeat(64)),
]);

/** The options of the clip `id` in a layout preset's tracks. */
function savedOptions(preset: Json, id: string): Json {
  const clips = (preset.parts.tracks.video as Json[]).flatMap((track) => track.clips ?? []);
  return clips.find((clip: Json) => clip.id === id).options;
}

describe('a layout preset of format 1 that uses a style pack', () => {
  const stored = fixture('v1-hand-made', 'layout-preset-style-pack.json');

  it('is upgraded by the pack: the clips rank the play as the pack leaderboard asked', () => {
    const upgraded = upgradeLayoutPreset(JSON.parse(stored), WITH_PACK) as Json;
    expect(upgraded.version).toBe(2);
    expect(checkLayoutPreset(upgraded, WITH_PACK)).toBeNull();
    expect(savedOptions(upgraded, 'leaderboard-1').order).toBe('pp');
    // The later leaderboard asked for the score; the first one that is on decides.
    expect(savedOptions(upgraded, 'lb-second').order).toBe('pp');
  });

  it('is read with the defaults for the pack when the pack is not known', () => {
    const read = readLayoutPresetJson(stored);
    if ('error' in read) throw new Error(read.error);
    expect(read.upgraded).toBe(true);
    expect(read.layoutPreset.stylePacks).toHaveLength(1);
    expect(savedOptions(read.layoutPreset as unknown as Json, 'lb-second').order).toBe('score');
  });
});

describe('a project of format 1 that uses a style pack', () => {
  const stored = JSON.parse(fixture('v1-hand-made', 'project-style-pack.json')) as Json;
  const upgrade = (styles: typeof WITH_PACK, accent: string): Json =>
    upgradeStoredProject(stored, 1, { styles, accent, auto: null }) as Json;
  const orders = (project: Json): unknown[] =>
    (project.timeline.video as Json[])
      .flatMap((track) => track.clips as Json[])
      .filter((clip) => clip.type === 'leaderboard')
      .map((clip) => clip.options.order);

  it('is upgraded with the pack and the accent of the user', () => {
    const upgraded = upgrade(WITH_PACK, '#ff5fa2');
    expect(orders(upgraded)).toEqual(['pp', 'pp']);
    expect(upgraded.scenes.playerCard[0].theme.accent).toBe('#ff5fa2');
  });

  it('is ranked by the defaults and drawn in the classic accent by the built-in styles alone', () => {
    const upgraded = upgrade(BUILTIN_STYLES, CLASSIC_THEME.accent);
    expect(orders(upgraded)).toEqual(['score', 'score']);
    expect(upgraded.scenes.playerCard[0].theme.accent).toBe(CLASSIC_THEME.accent);
  });
});
