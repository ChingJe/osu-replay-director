/**
 * The application's own styles (namespace `builtin`): the skin's HUD (`*.skin`), the application's
 * first widgets (`*.classic`), the flat overlay styles drawn from the component theme (small text,
 * info boxes, the leaderboard rows and cards, the strain area, the map info bar),
 * the elements the user adds (text, a picture, a video) and the scene cards. Layouts and layout
 * presets may name styles this version does not have (made by a newer one); those fall back to
 * their type's default (see `resolveStyle`).
 */

import type { ElementType, StyledType } from '../styles/element-types.ts';
import type { OptionSchema, OptionSpec } from '../styles/option-schema.ts';
import { createStyleRegistry } from '../styles/registry.ts';
import type { StyleDefinition, StyleNeed } from '../styles/registry.ts';
import { BUILTIN_PACKS } from './builtin/index.ts';
import { builtinPackStyle } from './pack-style.ts';

function style(
  type: StyledType,
  name: string,
  label: string,
  needs: readonly StyleNeed[] = [],
  options: OptionSchema = [],
): StyleDefinition {
  return { id: `builtin:${type}.${name}`, type, name: label, options, needs };
}

/** The skin's own look of a HUD element (its images and fonts, at the skin's place). */
function skin(type: ElementType, label: string, needs: readonly StyleNeed[] = []): StyleDefinition {
  return style(type, 'skin', label, ['skin', ...needs]);
}

function toggle(key: string, label: string, fallback: boolean): OptionSpec {
  return { key, kind: 'boolean', label, default: fallback };
}

/** A video of the library, by its hash. */
const VIDEO: OptionSpec = {
  key: 'file',
  kind: 'asset',
  label: 'Video',
  default: '',
  types: ['mp4', 'webm', 'mov', 'mkv'],
};

/** How a picture or video fills its element's box. */
const FIT: OptionSpec = {
  key: 'fit',
  kind: 'enum',
  label: 'Fit',
  default: 'contain',
  choices: [
    { value: 'contain', label: 'Contain' },
    { value: 'cover', label: 'Cover' },
    { value: 'fill', label: 'Stretch' },
  ],
};

/**
 * The styles that are not style packs: the skin's own looks, the playfield, the countdown, the
 * scene cards and the video. The packs' styles come after them (see `DEFINITIONS`).
 */
const NATIVE_STYLES: readonly StyleDefinition[] = [
  style('playfield', 'stable', 'Stable', ['skin', 'hits']),
  skin('score', 'Skin digits'),
  skin('accuracy', 'Skin digits'),
  skin('combo', 'Skin digits', ['hits']),
  skin('progress', 'Skin pie'),
  skin('health', 'Skin bar'),
  skin('keys', 'Skin keys', ['keys']),
  skin('skip', 'Skin button'),
  style('countdown', 'classic', 'Classic'),
  style('playerCard', 'centred', 'Centred', ['online']),
  style('playerCard', 'left', 'Left-aligned', ['online']),
  style(
    'playerCard',
    'compact',
    'Compact',
    ['online'],
    [toggle('stats', 'Statistics', true), toggle('playCount', 'Plays per month', false)],
  ),
  style('beatmapCard', 'centred', 'Centred', ['performance', 'online']),
  style('beatmapCard', 'left', 'Left-aligned', ['performance', 'online']),
  style(
    'beatmapCard',
    'compact',
    'Compact',
    ['performance', 'online'],
    [toggle('difficulty', 'CS, AR, OD, HP', true), toggle('website', 'Website statistics', true)],
  ),
  style('results', 'classic', 'Top plays', ['performance', 'online']),
  style(
    'results',
    'showcase',
    'Showcase',
    ['performance', 'online'],
    [
      toggle('strain', 'Strain graph', true),
      toggle('ranking', 'Leaderboard and rank', true),
      toggle('corners', 'Frame corners', true),
      toggle('ppSource', 'pp source', true),
    ],
  ),
  style(
    'video',
    'plain',
    'Video',
    [],
    [
      VIDEO,
      FIT,
      toggle('loop', 'Loop', false),
      {
        key: 'audio',
        kind: 'enum',
        label: 'Sound',
        default: 'muted',
        choices: [
          { value: 'muted', label: 'Muted' },
          { value: 'mix', label: 'Mix in' },
        ],
      },
      {
        key: 'volume',
        kind: 'number',
        label: 'Volume',
        default: 100,
        min: 0,
        max: 100,
        step: 1,
        unit: '%',
      },
      // Darkens the video's own pixels (like a black layer over the video alone), unlike opacity,
      // which would let what is behind it show through.
      {
        key: 'dim',
        kind: 'number',
        label: 'Dim',
        default: 0,
        min: 0,
        max: 100,
        step: 1,
        unit: '%',
      },
    ],
  ),
];

/**
 * Every built-in style: the native ones, then one for each built-in pack, in the order of
 * `BUILTIN_PACKS` (the only list of the packs). Within a type the picker lists the skin's style
 * first and the packs' after it, in that order.
 */
const DEFINITIONS: readonly StyleDefinition[] = [
  ...NATIVE_STYLES,
  ...BUILTIN_PACKS.map((pack) => builtinPackStyle(pack.manifest, pack.needs)),
];

/** The registry of the application's own styles. */
export const BUILTIN_STYLES = createStyleRegistry(DEFINITIONS);
