/**
 * The application's own styles (namespace `builtin`): the skin's HUD (`*.skin`), the application's
 * first widgets (`*.classic`), the flat overlay styles drawn from the component theme (small text,
 * info boxes, the key trail, the leaderboard rows and cards, the strain area, the map info bar),
 * the elements the user adds (text, a picture, a channel logo drawn from its name or a picture of
 * the user's) and the scene cards. Layouts and layout presets may name styles this version does not have (made by a
 * newer one); those fall back to their type's default (see `resolveStyle`).
 */

import type { ElementType, StyledType } from './element-types.ts';
import type { OptionSchema, OptionSpec } from './option-schema.ts';
import { BUILTIN_PACKS } from '../style-pack/builtin/index.ts';
import { builtinPackStyle } from '../style-pack/pack-style.ts';
import { createStyleRegistry } from './registry.ts';
import type { StyleDefinition, StyleNeed } from './registry.ts';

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

/** A text size option, in reference pixels. */
function textSize(fallback: number, min = 12, max = 64): OptionSpec {
  return {
    key: 'size',
    kind: 'number',
    label: 'Text size',
    default: fallback,
    min,
    max,
    step: 1,
    unit: 'px',
  };
}

function toggle(key: string, label: string, fallback: boolean): OptionSpec {
  return { key, kind: 'boolean', label, default: fallback };
}

/** How many leaderboard rows show (the live row is always one of them). */
function rows(fallback: number, max = 10, label = 'Rows'): OptionSpec {
  return { key: 'rows', kind: 'number', label, default: fallback, min: 3, max, step: 1 };
}

/** What the leaderboard ranks the play by; the playback reads it (`leaderboardOrder`). */
const LEADERBOARD_ORDER: OptionSpec = {
  key: 'order',
  kind: 'enum',
  label: 'Sort by',
  default: 'pp',
  choices: [
    { value: 'pp', label: 'pp' },
    { value: 'score', label: 'Score' },
  ],
};

/** The kinds of picture an image or logo element can show. */
const PICTURE_TYPES = ['png', 'jpeg', 'webp', 'gif'] as const;

/** A picture of the library, by its hash. */
const PICTURE: OptionSpec = {
  key: 'file',
  kind: 'asset',
  label: 'Picture',
  default: '',
  types: PICTURE_TYPES,
};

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
    { value: 'stretch', label: 'Stretch' },
  ],
};

/** The longest text of a text element, characters. */
export const MAX_TEXT_ELEMENT = 2000;

/** The options of a generated channel logo: its name (the initials come from it) and colour. */
const LOGO_OPTIONS: OptionSchema = [
  { key: 'channel', kind: 'text', label: 'Channel', default: 'My Channel', maxLength: 40 },
  { key: 'colour', kind: 'colour', label: 'Colour', default: 'accent' },
];

/** The style of the built-in pack `id`: its options and needs come from the pack itself. */
function packStyle(id: string): StyleDefinition {
  const pack = BUILTIN_PACKS.find((entry) => entry.manifest.id === id);
  if (pack === undefined) throw new Error(`There is no built-in style pack ${id}`);
  return builtinPackStyle(pack.manifest, pack.needs);
}

const DEFINITIONS: readonly StyleDefinition[] = [
  style('playfield', 'stable', 'Stable', ['skin', 'hits']),
  skin('score', 'Skin digits'),
  style('score', 'classic', 'Classic'),
  style('score', 'small', 'Small text', [], [textSize(30)]),
  skin('accuracy', 'Skin digits'),
  style('accuracy', 'classic', 'Classic'),
  style('accuracy', 'small', 'Small text', [], [textSize(24)]),
  skin('combo', 'Skin digits', ['hits']),
  packStyle('builtin:combo.classic'),
  packStyle('builtin:combo.small'),
  style(
    'combo',
    'box',
    'Info box',
    ['hits', 'performance'],
    [toggle('max', 'Show max combo', true)],
  ),
  skin('progress', 'Skin pie'),
  style('progress', 'classic', 'Classic'),
  skin('health', 'Skin bar'),
  packStyle('builtin:health.classic'),
  skin('keys', 'Skin keys', ['keys']),
  style(
    'keys',
    'classic',
    'Classic',
    ['keys'],
    [{ key: 'counts', kind: 'boolean', label: 'Show counts', default: true }],
  ),
  style(
    'keys',
    'trail',
    'Trail',
    ['keys'],
    [
      {
        key: 'speed',
        kind: 'number',
        label: 'Scroll speed',
        default: 600,
        min: 100,
        max: 1500,
        step: 10,
        unit: 'px/s',
      },
      { key: 'k1', kind: 'colour', label: 'First key colour', default: 'accent' },
      { key: 'k2', kind: 'colour', label: 'Second key colour', default: 'muted' },
      {
        key: 'fade',
        kind: 'number',
        label: 'Fade out',
        default: 60,
        min: 0,
        max: 100,
        step: 1,
        unit: '%',
      },
      toggle('counts', 'Show counts', true),
    ],
  ),
  skin('skip', 'Skin button'),
  style('countdown', 'classic', 'Classic'),
  packStyle('builtin:hitError.game'),
  packStyle('builtin:hitError.classic'),
  packStyle('builtin:hitError.ur'),
  style('judgements', 'classic', 'Classic', ['hits']),
  style(
    'pp',
    'classic',
    'Classic',
    ['performance'],
    [{ key: 'showFc', kind: 'boolean', label: 'Show FC pp', default: true }],
  ),
  style(
    'pp',
    'plain',
    'Number',
    ['performance'],
    [
      textSize(34, 12, 96),
      { key: 'decimals', kind: 'number', label: 'Decimals', default: 0, min: 0, max: 2, step: 1 },
      toggle('plate', 'Plate', true),
    ],
  ),
  style(
    'pp',
    'fc',
    'Number + FC',
    ['performance'],
    [
      textSize(34, 12, 96),
      { key: 'fcLabel', kind: 'text', label: 'FC label', default: 'if FC', maxLength: 24 },
    ],
  ),
  style(
    'pp',
    'box',
    'Info box',
    ['performance'],
    [
      { key: 'label', kind: 'text', label: 'Label', default: 'PP', maxLength: 24 },
      toggle('fc', 'Show FC pp', true),
    ],
  ),
  style('stars', 'classic', 'Classic', ['performance']),
  style('bpm', 'classic', 'Classic'),
  style('strainGraph', 'classic', 'Classic', ['performance']),
  style(
    'strainGraph',
    'area',
    'Area',
    ['performance'],
    [
      { key: 'aim', kind: 'colour', label: 'Aim colour', default: 'accent' },
      { key: 'speed', kind: 'colour', label: 'Speed colour', default: 'muted' },
      toggle('progress', 'Played portion', true),
    ],
  ),
  style(
    'leaderboard',
    'classic',
    'Classic',
    ['online', 'performance'],
    [
      {
        key: 'rows',
        kind: 'number',
        label: 'Rows',
        // As the leaderboard widget draws them (`LEADERBOARD_ROWS` of the renderer).
        default: 5,
        min: 3,
        max: 10,
        step: 1,
      },
      {
        key: 'order',
        kind: 'enum',
        label: 'Sort by',
        default: 'pp',
        choices: [
          { value: 'pp', label: 'pp' },
          { value: 'score', label: 'Score' },
        ],
      },
    ],
  ),
  style(
    'leaderboard',
    'compact',
    'Compact rows',
    ['online', 'performance'],
    [
      rows(7),
      LEADERBOARD_ORDER,
      { key: 'highlight', kind: 'colour', label: 'Highlight', default: 'accent' },
    ],
  ),
  style(
    'leaderboard',
    'avatar',
    'Avatar + grade',
    ['online', 'performance'],
    [
      rows(7),
      LEADERBOARD_ORDER,
      toggle('avatar', 'Avatars', true),
      toggle('stats', 'Score and combo line', true),
      toggle('footer', 'Sort order footer', true),
    ],
  ),
  style(
    'leaderboard',
    'card',
    'Showcase cards',
    ['online', 'performance'],
    [
      rows(6, 8, 'Cards'),
      LEADERBOARD_ORDER,
      {
        key: 'stagger',
        kind: 'number',
        label: 'Stagger',
        default: 18,
        min: 0,
        max: 40,
        step: 1,
        unit: 'px',
      },
      { key: 'fill', kind: 'colour', label: 'Live card colour', default: '#232328' },
    ],
  ),
  style('playerInfo', 'classic', 'Classic', ['online']),
  style(
    'mapInfo',
    'broadcast',
    'Broadcast bar',
    ['performance', 'online', 'hits'],
    [toggle('corners', 'Frame corners', true), toggle('player', 'Player name', true)],
  ),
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
    'text',
    'plain',
    'Text',
    [],
    [
      {
        key: 'text',
        kind: 'template',
        label: 'Text',
        default: 'New text',
        maxLength: MAX_TEXT_ELEMENT,
        purpose: 'scene',
      },
      textSize(40, 8, 200),
      { key: 'colour', kind: 'colour', label: 'Colour', default: 'text' },
      {
        key: 'weight',
        kind: 'enum',
        label: 'Weight',
        default: 'bold',
        choices: [
          { value: 'regular', label: 'Regular' },
          { value: 'bold', label: 'Bold' },
        ],
      },
      {
        key: 'align',
        kind: 'enum',
        label: 'Align',
        default: 'center',
        choices: [
          { value: 'left', label: 'Left' },
          { value: 'center', label: 'Centre' },
          { value: 'right', label: 'Right' },
        ],
      },
      { key: 'font', kind: 'font', label: 'Font', default: 'display' },
    ],
  ),
  style('image', 'plain', 'Picture', [], [PICTURE, FIT]),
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
  style('logo', 'ring', 'Ring', [], LOGO_OPTIONS),
  style('logo', 'badge', 'Badge', [], LOGO_OPTIONS),
  style('logo', 'picture', 'Own picture', [], [PICTURE]),
];

/** The registry of the application's own styles. */
export const BUILTIN_STYLES = createStyleRegistry(DEFINITIONS);
