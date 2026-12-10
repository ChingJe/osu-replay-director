/**
 * The thumbnails of the files that released versions wrote draw the same from one version of the
 * program to the next. Each sample (a project and a layout preset of format version 1) is made to
 * hold each of the four sets' thumbnail styles with each choice of the `Accent` option and each
 * of a few themes, read as the program reads a file of that version, and drawn in every state
 * the thumbnails are looked at in; a digest of every frame tree is kept in a snapshot file made
 * from the program as it was before the sets' thumbnails read their fonts and colours from the
 * thumbnail's theme. A later version that draws any of them differently shows as a change to the
 * file, which is not to be accepted (`vitest -u`): a changed frame is a change to how an old file
 * draws.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { readLayoutPresetJson } from '../src/layout-presets/read-layout-preset.ts';
import { upgradeStoredProject } from '../src/project-format/upgrade.ts';
import type { ThumbnailDesign } from '../src/thumbnail/design.ts';
import {
  ARC_THEME,
  ARCADE_THEME,
  BLOCK_THEME,
  BUILTIN_THEMES,
  CLASSIC_THEME,
  DIRECTOR_THEME,
  HAIRLINE_THEME,
} from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { outline } from './set-pack-outline.ts';
import { designFrame } from './thumbnail-design-frame.ts';
import { thumbnailStates } from './thumbnail-states.ts';

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

const read = (name: string): Json =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf-8'),
  ) as Json;

const SETS = ['arc', 'block', 'hairline', 'arcade'] as const;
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

/** A digest of the frame trees of `design` in every state. */
function digestOf(design: ThumbnailDesign): string {
  const hash = createHash('sha256');
  for (const state of STATES) hash.update(`${state.name}\n${outline(designFrame(design, state))}`);
  return hash.digest('hex').slice(0, 16);
}

/**
 * The digests the sets' thumbnails had before they read their theme, one line for each sample, set,
 * theme and `Accent` (`__snapshots__/thumbnails-upgrade/before.txt`, made from the program as it
 * was then and kept as it is).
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
  it('draw as they did before they read the fonts and colours of their theme', () => {
    const different: string[] = [];
    let compared = 0;
    let exceptions = 0;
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
            const old = theme ?? CLASSIC_THEME;
            if (
              accent === 'surface' &&
              old.colours.surfaceAlpha < 1 &&
              old.colours.surface !== BUILTIN_THEMES[set].colours.surface
            ) {
              // The one thing that cannot stay as it was: when the style's surface colour is not the
              // theme's, the accent that is the surface colour was
              // drawn with the surface's opacity, and a colour an option holds has none. It is the
              // surface colour of the theme it was, opaque (see `thumbnail-set-values.test.ts`).
              expect(design.options.accent, key).toBe(old.colours.surface);
              exceptions += 1;
              continue;
            }
            compared += 1;
            if (digestOf(design) !== BEFORE.get(key)) different.push(key);
          }
        }
      }
    };
    for (const name of PROJECTS) sample(name, 'project');
    for (const name of PRESETS) sample(name, 'preset');
    expect(different).toEqual([]);
    // Nothing was left out: every line of the record is compared or is the exception.
    expect(compared + exceptions).toBe(BEFORE.size);
    expect(exceptions).toBeLessThan(compared / 5);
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
