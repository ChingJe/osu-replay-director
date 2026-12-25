/**
 * The thumbnails of the files that released versions wrote draw as recorded. Each sample (a
 * project and a layout preset of format version 1) is made to hold each of the sets' thumbnail
 * styles with each choice of the `Accent` option and each of a few themes, read as the program
 * reads a file of that version, and drawn in every state the thumbnails are looked at in; a
 * digest of every frame tree is kept in a snapshot file. A frame that changes shows as a change
 * to how an old file draws. One change is meant and is taken back before the comparison: the
 * misses of the Hairline thumbnail are in the accent of the design. The record is drawn again
 * only when the sets' thumbnails are redrawn on purpose: nothing but the commit that says so
 * changes it, and the loops below make it (`vitest -u` does not touch it).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { readLayoutPresetJson } from '../src/layout-presets/read-layout-preset.ts';
import { upgradeStoredProject } from '../src/project-format/upgrade.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { ThumbnailDesign } from '../src/thumbnail/design.ts';
import {
  ARC_THEME,
  ARCADE_THEME,
  BLOCK_THEME,
  CLASSIC_THEME,
  DIRECTOR_THEME,
  HAIRLINE_THEME,
} from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { outline } from './set-pack-outline.ts';
import { colourOption, designFrame } from './thumbnail-design-frame.ts';
import { thumbnailStates } from './thumbnail-states.ts';
import { LEGACY_THUMBNAIL_LOOKS } from '../src/thumbnail/set-values.ts';

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

const read = (name: string): Json =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf-8'),
  ) as Json;

const SETS = LEGACY_THUMBNAIL_LOOKS;
/** Every choice of the `Accent` option: the four roles and a colour of its own. */
const ACCENTS = ['accent', 'text', 'muted', 'surface', '#c0ffee'] as const;

/** The themes a file may have held: none of its own (the classic one), and each kind of own theme. */
const THEMES: readonly [string, ComponentTheme | null, string][] = [
  ['no theme', null, CLASSIC_THEME.accent],
  ['no theme, accent of the settings', null, '#ff66aa'],
  ['classic, accent changed', { ...CLASSIC_THEME, accent: '#12ab34' }, CLASSIC_THEME.accent],
  ['showcase', DIRECTOR_THEME, CLASSIC_THEME.accent],
  ['arc', ARC_THEME, CLASSIC_THEME.accent],
  ['block', BLOCK_THEME, CLASSIC_THEME.accent],
  ['hairline', HAIRLINE_THEME, CLASSIC_THEME.accent],
  ['arcade', ARCADE_THEME, CLASSIC_THEME.accent],
  ['arc, accent changed', { ...ARC_THEME, accent: '#12ab34' }, CLASSIC_THEME.accent],
  ['another base', { ...ARC_THEME, baseId: 'mine' }, CLASSIC_THEME.accent],
];

const PROJECTS = [
  'v0.2.2/project-filtered-by-replay-mods.json',
  'v0.2.2/project-game-sound-levels.json',
  'v0.2.2/project-leaderboard-on-second-track.json',
  'v0.2.2/project-no-leaderboard.json',
  'v0.2.2/project-stored-by-0-1-0.json',
  'v0.2.2/project-two-leaderboards.json',
  'v1-hand-made/project-style-pack.json',
] as const;
const PRESETS = [
  'v0.2.2/layout-preset.json',
  'v1-hand-made/layout-preset-style-pack.json',
] as const;

/** The samples that are drawn with every theme; the others, with the one they were saved with. */
const ALL_THEMES: readonly string[] = [PROJECTS[5], PRESETS[0]];

/** The thumbnail of the project sample `name` as it reads after the upgrade. */
function projectThumbnail(
  name: string,
  styleId: string,
  accent: string,
  theme: ComponentTheme | null,
  settingsAccent: string,
): ThumbnailDesign {
  const file = read(name);
  file.thumbnail = { ...file.thumbnail, styleId, options: { accent } };
  if (theme === null) delete file.theme;
  else file.theme = theme;
  const upgraded = upgradeStoredProject(file, 1, {
    styles: BUILTIN_STYLES,
    accent: settingsAccent,
    auto: null,
  }) as Json;
  return upgraded.thumbnail as ThumbnailDesign;
}

/** The thumbnail of the layout preset sample `name` as it reads after the upgrade. */
function presetThumbnail(
  name: string,
  styleId: string,
  accent: string,
  theme: ComponentTheme | null,
): ThumbnailDesign {
  const file = read(name);
  file.parts.thumb = { ...file.parts.thumb, styleId, options: { accent } };
  if (theme === null) delete file.parts.theme;
  else file.parts.theme = theme;
  const result = readLayoutPresetJson(JSON.stringify(file));
  if (!('layoutPreset' in result)) throw new Error(result.error);
  return result.layoutPreset.parts.thumb as ThumbnailDesign;
}

const STATES = thumbnailStates().filter((state) => state.extreme !== true);

/** The colour the released Hairline thumbnail wrote the misses in, whatever the design's accent. */
const RELEASED_MISS = colourOfHex('#ff4f1f')!;

/**
 * `frame` with the misses of a Hairline thumbnail as the releases drew them, where they are now in
 * the accent of the design; a miss in any other colour stays, and shows as a difference.
 */
function asReleased(frame: readonly FrameNode[], accent: unknown): FrameNode[] {
  return frame.map((node): FrameNode => {
    if (node.type === 'group') return { ...node, children: asReleased(node.children, accent) };
    const isMiss =
      node.type === 'text' && node.id === 'result-text' && isDeepStrictEqual(node.colour, accent);
    return isMiss ? { ...node, colour: RELEASED_MISS } : node;
  });
}

/** A digest of the frame trees of `design` in every state. */
function digestOf(design: ThumbnailDesign): string {
  const hash = createHash('sha256');
  const accent =
    design.styleId === 'builtin:thumbnail.hairline'
      ? colourOption(String(design.options.accent), design.theme)
      : null;
  for (const state of STATES) {
    const drawn = designFrame(design, state);
    const missed = accent !== null && state.facts.status.misses! > 0;
    hash.update(`${state.name}\n${outline(missed ? asReleased(drawn, accent) : drawn)}`);
  }
  return hash.digest('hex').slice(0, 16);
}

/**
 * The digests the sets' thumbnails have, one line for each sample, set, theme and `Accent`
 * (`__snapshots__/thumbnails-upgrade/before.txt`: its name is from the time it recorded what the
 * program drew before the thumbnails read their theme).
 */
const BEFORE = new Map(
  readFileSync(
    fileURLToPath(new URL('./__snapshots__/thumbnails-upgrade/before.txt', import.meta.url)),
    'utf-8',
  )
    .trimEnd()
    .split('\n')
    .map((line): [string, string] => {
      const at = line.lastIndexOf(': ');
      return [line.slice(0, at), line.slice(at + 2)];
    }),
);

describe('the thumbnails of the released samples', () => {
  it('draw as recorded for every sample, set, theme and accent', () => {
    const different: string[] = [];
    let compared = 0;
    const sample = (name: string, kind: 'project' | 'preset'): void => {
      // Every theme for the samples chosen to have them; the others, the theme they were saved with.
      const themes: readonly [string, ComponentTheme | null, string][] = ALL_THEMES.includes(name)
        ? THEMES
        : [['as saved', kind === 'preset' ? savedPresetTheme(name) : null, CLASSIC_THEME.accent]];
      for (const [themeName, theme, settingsAccent] of themes) {
        for (const set of SETS) {
          for (const accent of ACCENTS) {
            const styleId = `builtin:thumbnail.${set}`;
            const design =
              kind === 'project'
                ? projectThumbnail(name, styleId, accent, theme, settingsAccent)
                : presetThumbnail(name, styleId, accent, theme);
            const key = `${name} | ${themeName} | ${set} | ${accent}`;
            compared += 1;
            if (digestOf(design) !== BEFORE.get(key)) different.push(key);
          }
        }
      }
    };
    for (const name of PROJECTS) sample(name, 'project');
    for (const name of PRESETS) sample(name, 'preset');
    expect(different).toEqual([]);
    // Nothing was left out: every line of the record is compared.
    expect(compared).toBe(BEFORE.size);
  }, 120_000);

  it('has a state of every result in the thumbnails it draws', () => {
    expect(STATES.map((state) => state.name)).toContain('project, 3-misses-2-slider-breaks');
    expect(STATES.length).toBeGreaterThanOrEqual(10);
  });
});

/** The theme part a preset sample was saved with (a preset of version 1 has one, or none). */
function savedPresetTheme(name: string): ComponentTheme | null {
  const file = read(name);
  return (file.parts.theme as ComponentTheme | undefined) ?? null;
}
