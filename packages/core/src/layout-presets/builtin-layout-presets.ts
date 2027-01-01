/**
 * The built-in presets:
 * - **Stable+**: the gameplay as osu! stable shows it (the skin's HUD and key overlay), with
 *   only what stable lacks added: a live pp counter and a hit error bar.
 * - **Showcase**: for showcase videos: a map info bar across the top, the strain graph and the
 *   leaderboard on the left, boxes for the combo, the unstable rate and the pp along the bottom,
 *   and a key overlay with trails.
 * - **Arc** (and each set of styles that follows it, `SETS`): the information elements in the Arc set of styles (`sets/`): a bar across the
 *   top with the player, the numbers either side of it, the strain graph and the leaderboard in
 *   the left column, the keys in the right one, and the combo, the hit error module and the pp
 *   along the bottom; none of them inside the playfield.
 * - **Arc Vertical** and those after it: for vertical videos, in the vertical styles of a set.
 * - **No HUD**: the playfield and the cursor alone, for map showcases and edits. The beatmap's
 *   countdown stays, as part of the map; the skip button, a prompt of the game, does not.
 *
 * All but No HUD keep the skip button and the countdown. Showcase is drawn in the director theme,
 * Stable+ and No HUD in the classic theme and each set in its own; their scenes are the cards of
 * the Arc look, and a set's are those of its own look.
 * A preset has no time line rules: its tracks have one clip for each element over the whole play,
 * and are laid out on the project's time line like any layout preset's tracks.
 *
 * A style a preset names that this version does not have shows in its type's default style
 * (`resolveClipLooks`).
 */

import type { SceneKind } from '../scene-kinds.ts';
import type { FrameShape, LayoutRect } from '../styles/reference-frame.ts';
import { verticalStyleOf } from '../styles/style-shape.ts';
import { LAYOUT_BOXES, PRESET_ELEMENT_TYPES } from '../style-packs/builtin/sets/geometry.ts';
import type { SetElementType } from '../style-packs/builtin/sets/geometry.ts';
import type { LookId } from '../theme/looks.ts';
import { ARC_TOKENS } from '../style-packs/builtin/sets/arc.ts';
import { ARCADE_TOKENS } from '../style-packs/builtin/sets/arcade.ts';
import { BLOCK_TOKENS } from '../style-packs/builtin/sets/block.ts';
import { FACET_TOKENS } from '../style-packs/builtin/sets/facet.ts';
import { HAIRLINE_TOKENS } from '../style-packs/builtin/sets/hairline.ts';
import { RISO_TOKENS } from '../style-packs/builtin/sets/riso.ts';
import { VISOR_TOKENS } from '../style-packs/builtin/sets/visor.ts';
import { SETS } from '../style-packs/builtin/sets/index.ts';
import type { SetTokens } from '../style-packs/builtin/sets/token-types.ts';
import { LOOK_IDS } from '../theme/looks.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { BuiltinLayoutPreset } from './builtin-layout-preset.ts';
import type { LayoutPresetParts } from './layout-preset.ts';
import { builtinTracks } from './builtin-tracks.ts';
import type { BuiltinTrackEntry } from './builtin-tracks.ts';
import type { LayoutPresetTracks } from '../edit/preset-tracks.ts';
import type { VideoKind } from '../edit/video-kind.ts';
import { defaultOptions } from '../styles/option-schema.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import { newCardBehind } from '../style-packs/scene-style-timing.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { newThumbnailOptions } from '../edit/thumbnail-edit.ts';

/** An element of a preset: the id of its track (kebab-case), its type and style, and its box. */
function element(
  id: string,
  type: BuiltinTrackEntry['type'],
  style: string,
  rect: LayoutRect | null,
  options: OptionValues = {},
): BuiltinTrackEntry {
  return { id, type, style, rect, options };
}

function box(x: number, y: number, width: number, height: number): LayoutRect {
  return { x, y, width, height };
}

/** What every preset keeps over the playfield: the skip button and the countdown. */
const GAME_PROMPTS = [
  element('skip', 'skip', 'skin', null),
  element('countdown', 'countdown', 'classic', null),
];

/** `value` with every object in it frozen, so that shared built-in data cannot be changed. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const entry of Object.values(value)) deepFreeze(entry);
  }
  return value;
}

/**
 * A preset whose parts are made, and frozen, when they are first read: they need the options of
 * every style the preset names, and every process loads this list.
 */
export function preset(
  id: string,
  name: string,
  description: string,
  makeParts: () => BuiltinLayoutPreset['parts'],
  kind: VideoKind = { shape: 'horizontal', plays: 1 },
): Readonly<BuiltinLayoutPreset> {
  let parts: BuiltinLayoutPreset['parts'] | null = null;
  return Object.freeze({
    id,
    name,
    description,
    ...(kind.shape === 'vertical' ? { shape: kind.shape } : {}),
    ...(kind.plays === 2 ? { plays: kind.plays } : {}),
    get parts() {
      parts ??= deepFreeze(makeParts());
      return parts;
    },
  });
}

/**
 * The three cards of a look of the cards (`LOOK_IDS`) drawn with `theme`, with every option at
 * its default: an option left out would be read as one a stored card lacks, which for some
 * options means the value the card had before it existed.
 */
export function cardScenes(
  look: LookId,
  theme: ComponentTheme,
  shape: FrameShape = 'horizontal',
  plays: 1 | 2 = 1,
): Required<LayoutPresetParts>['scenes'] {
  const card = (kind: SceneKind) => {
    const horizontal = plays === 1 ? `builtin:${kind}.${look}` : styleForTwo(kind, look);
    const vertical = shape === 'vertical' ? verticalStyleOf(BUILTIN_STYLES, horizontal) : null;
    const styleId = vertical?.id ?? horizontal;
    return { styleId, options: defaultOptions(BUILTIN_STYLES.get(styleId)!.options), theme };
  };
  const results = card('results');
  const behind = newCardBehind({ scene: 'results', styleId: results.styleId }, shape, [])!;
  return {
    playerCard: [card('playerCard')],
    beatmapCard: [card('beatmapCard')],
    results: [shape === 'vertical' ? { ...results, behind } : results],
  };
}

/** The style of `look` for a card of two plays, else Arc's; the player card has one for one play only. */
function styleForTwo(kind: SceneKind, look: LookId): string {
  const styles = [`${look}-pair`, 'arc-pair', look].map((name) => `builtin:${kind}.${name}`);
  return styles.find((id) => BUILTIN_STYLES.get(id) !== undefined)!;
}

const STABLE_PLUS = preset(
  'builtin:stable-plus',
  'Stable+',
  'Looks like stable gameplay, plus a live pp counter.',
  () => ({
    tracks: builtinTracks(
      [
        element('skin-score', 'score', 'skin', null),
        element('skin-accuracy', 'accuracy', 'skin', null),
        element('skin-progress', 'progress', 'skin', null),
        element('skin-health', 'health', 'skin', null),
        element('skin-combo', 'combo', 'skin', null),
        element('skin-keys', 'keys', 'skin', null),
        ...GAME_PROMPTS,
        element('hit-error', 'hitError', 'game', box(625, 1053, 670, 27)),
        element('pp', 'pp', 'plain', box(1736, 136, 170, 52), { size: 36 }),
      ],
      CLASSIC_THEME,
    ),
    scenes: cardScenes('arc', CLASSIC_THEME),
  }),
);

const SHOWCASE = preset(
  'builtin:showcase',
  'Showcase',
  'For showcase videos: a map info bar, strain graph and leaderboard, boxes below.',
  () => ({
    tracks: builtinTracks(
      [
        ...GAME_PROMPTS,
        element('map-info', 'mapInfo', 'broadcast', box(460, 0, 1000, 120)),
        // The side blocks are smaller than their styles' natural boxes (320 by 200, 340 by 440 and
        // 360 by 96), at the frame's edges and outside the playfield (circles on its edge of CS 5.4
        // and below can pass under them). The strain graph and the leaderboard are 315 wide, with
        // 14 px between them. The strain graph is 315 by 196.875 (0.984 of its natural size, in
        // its proportions); the leaderboard is 315 by 408 (0.927 of its natural size, rows about
        // 52 px apart; this style is scaled as a whole, so its box keeps the proportions of the
        // natural 340 by 440). The keys, whose lanes are drawn the whole width, are 315 by 84
        // (0.875), centred on y 448.
        element('strain-graph', 'strainGraph', 'area', box(0, 139.125, 315, 196.875)),
        element('leaderboard', 'leaderboard', 'avatar', box(0, 350, 315, 408)),
        element('combo', 'combo', 'box', box(580, 996, 220, 64)),
        element('hit-error', 'hitError', 'ur', box(820, 972, 280, 92)),
        element('pp', 'pp', 'box', box(1120, 996, 220, 64)),
        element('keys', 'keys', 'trail', box(1605, 406, 315, 84)),
      ],
      DIRECTOR_THEME,
    ),
    scenes: cardScenes('arc', DIRECTOR_THEME),
  }),
);

/**
 * What a set's layout preset gives a clip of a type beyond the pack's defaults: the Arc
 * leaderboard's gap between the pp and the mods, 13 px (about 14 px drawn at its box's 1.06
 * scale). The option's own default is 4, the gap rows had before the option existed, so
 * that clips stored without it look as they did.
 */
const SET_OPTIONS: Readonly<Record<string, Readonly<Record<string, OptionValues>>>> = {
  arc: { leaderboard: { modsGap: 13 } },
};

/** An element of a set, where every set's layout preset puts it: in its box (`LAYOUT_BOXES`). */
function setElement(tokens: SetTokens, type: SetElementType): BuiltinTrackEntry {
  const { x, y, width, height } = LAYOUT_BOXES[type];
  return element(
    kebab(type),
    type,
    tokens.id,
    box(x, y, width, height),
    SET_OPTIONS[tokens.id]?.[type],
  );
}

/** `hitError` as `hit-error`: the id of the track an element of that type gets. */
function kebab(type: string): string {
  return type.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** The thumbnail of a set: its style with the style's defaults, no layers, in the set's theme. */
export function setThumbnail(
  look: LookId,
  theme: ComponentTheme,
): Required<LayoutPresetParts>['thumb'] {
  return {
    styleId: `builtin:thumbnail.${look}`,
    options: newThumbnailOptions(BUILTIN_STYLES.get(`builtin:thumbnail.${look}`)!.options),
    theme,
    styleHidden: false,
    layers: [],
    fields: {},
  };
}

/**
 * The layout preset of a set: its packs in their boxes, the cards and the thumbnail of its look and
 * the theme the set comes with.
 */
function setPreset(tokens: SetTokens): Readonly<BuiltinLayoutPreset> {
  return preset(`builtin:${tokens.id}`, tokens.name, tokens.description, () => ({
    tracks: builtinTracks(
      [...GAME_PROMPTS, ...PRESET_ELEMENT_TYPES.map((type) => setElement(tokens, type))],
      tokens.theme,
    ),
    scenes: cardScenes(tokens.id, tokens.theme),
    thumb: setThumbnail(tokens.id, tokens.theme),
  }));
}

/** One preset for each set of styles, in the order of `SETS`. */
const SET_PRESETS = SETS.map(setPreset);

const VERTICAL_PLAYFIELD = box(108, 467, 864, 648);

interface VerticalPlaces {
  readonly health: readonly [rect: LayoutRect, options: OptionValues];
  /** Left out where the look has a vertical style of its own for the accuracy. */
  readonly accuracy?: readonly [rect: LayoutRect, options?: OptionValues];
  /** What else keeps the graph without texts, which are too small to read on a phone. */
  readonly strainOptions?: OptionValues;
}

function verticalPreset(
  { id, name, theme, edges = {} }: SetTokens,
  description: string,
  places: VerticalPlaces,
): Readonly<BuiltinLayoutPreset> {
  const own = `${id}-vertical`;
  /** An element drawn as the horizontal look does: in its vertical style where that has edges. */
  const shared = (
    type: SetElementType,
    rect: LayoutRect,
    options: OptionValues = {},
  ): BuiltinTrackEntry =>
    element(kebab(type), type, edges[type] === undefined ? id : own, rect, options);
  return preset(
    `builtin:${own}`,
    `${name} Vertical`,
    description,
    () => ({
      tracks: builtinTracks(
        [
          ...GAME_PROMPTS,
          element('map-info', 'mapInfo', own, null),
          element('player-info', 'playerInfo', own, null),
          shared('health', ...places.health),
          element('hit-error', 'hitError', own, null),
          element('judgements', 'judgements', own, null),
          element('keys', 'keys', own, null),
          element('combo', 'combo', own, null),
          element('pp', 'pp', own, null),
          places.accuracy === undefined
            ? element('accuracy', 'accuracy', own, null)
            : shared('accuracy', ...places.accuracy),
          element('leaderboard', 'leaderboard', own, null),
          shared('strainGraph', VERTICAL_STRAIN, {
            legend: false,
            // A phone writes the title of the video in white over it.
            dimPlayed: true,
            ...places.strainOptions,
          }),
        ],
        theme,
        VERTICAL_PLAYFIELD,
      ),
      scenes: cardScenes(id, theme, 'vertical'),
      thumb: setThumbnail(id, theme),
    }),
    { shape: 'vertical', plays: 1 },
  );
}

const VERTICAL_STRAIN = box(72, 1650, 936, 130);
const barAt = (y: number): LayoutRect => box(72, y, 936, 59.904);
const LEFT_ACCURACY = box(200, 1516, 260, 72);
const RIGHT_ACCURACY = box(620, 1514, 260, 72);

const VERTICAL_PRESETS = [
  verticalPreset(
    ARC_TOKENS,
    'For vertical videos: the song and the player over the playfield, the counters under it.',
    {
      health: [barAt(327.5), { thickness: 10 }],
      // Left of 200: the edge round the grade stays clear of the plate of the place.
      accuracy: [box(186, 1516, 260, 72)],
    },
  ),
  verticalPreset(
    BLOCK_TOKENS,
    'For vertical videos: square blocks over and under the playfield, the combo and the pp the largest.',
    {
      // The bar of the look starts 11 px inside its box: this one is to reach the sides of the frame.
      health: [box(-11, 350.5, 1102, 70.528), { gap: 94 }],
      accuracy: [RIGHT_ACCURACY],
    },
  ),
  verticalPreset(
    HAIRLINE_TOKENS,
    'For vertical videos: light type and thin lines over and under the playfield, on no plates.',
    {
      health: [box(72, 276.75, 936, 96), { gap: 156 }],
      accuracy: [box(594, 1505, 286, 79.2), { label: false }],
    },
  ),
  verticalPreset(
    ARCADE_TOKENS,
    'For vertical videos: slanted plates either side of a round picture over the playfield, a large combo under it.',
    {
      health: [barAt(338), { gap: 178 }],
      accuracy: [box(616, 1514, 260, 72)],
    },
  ),
  verticalPreset(
    RISO_TOKENS,
    'For vertical videos: the player and the song on paper over the playfield, the counters on tickets under it.',
    {
      health: [barAt(370), { gap: 60 }],
      strainOptions: { title: false, darkPaper: true },
    },
  ),
  verticalPreset(
    VISOR_TOKENS,
    'For vertical videos: the song and the player in brackets over the playfield, the counters under it.',
    {
      health: [barAt(366.5), { gap: 60 }],
      accuracy: [LEFT_ACCURACY, { label: false }],
      strainOptions: { title: false },
    },
  ),
  verticalPreset(
    FACET_TOKENS,
    'For vertical videos: cut plates either side of the player over the playfield, the counters under it.',
    {
      health: [barAt(286), { gap: 144 }],
      accuracy: [LEFT_ACCURACY],
    },
  ),
];

const NO_HUD = preset(
  'builtin:no-hud',
  'No HUD',
  'Clean gameplay for map showcases and edits: no score, combo or other overlays.',
  () => ({
    tracks: builtinTracks([element('countdown', 'countdown', 'classic', null)], CLASSIC_THEME),
    scenes: cardScenes('arc', CLASSIC_THEME),
  }),
);

/**
 * The built-in presets, in the order the library lists them; frozen all the way down
 * (`applyBuiltinLayoutPreset` copies what it gives).
 */
export const BUILTIN_LAYOUT_PRESETS: readonly Readonly<BuiltinLayoutPreset>[] = Object.freeze([
  STABLE_PLUS,
  SHOWCASE,
  ...SET_PRESETS,
  NO_HUD,
  ...VERTICAL_PRESETS,
]);

/**
 * The tracks of a video made without a layout preset, every clip drawn with a copy of `theme`: the
 * skin's HUD (score, accuracy, progress, health and combo), the skip button and the countdown, the
 * key overlay, hit error bar and judgement counts, and the pp, leaderboard, player info and
 * progress widgets.
 */
export function defaultPresetTracks(theme: Readonly<ComponentTheme>): LayoutPresetTracks {
  return builtinTracks(
    [
      element('skin-score', 'score', 'skin', null),
      element('skin-accuracy', 'accuracy', 'skin', null),
      element('skin-progress', 'progress', 'skin', null),
      element('skin-health', 'health', 'skin', null),
      element('skin-combo', 'combo', 'skin', null),
      ...GAME_PROMPTS,
      element('keys', 'keys', 'classic', box(1832, 380, 72, 160)),
      element('hit-error', 'hitError', 'game', box(625, 1053, 670, 27)),
      element('judgements', 'judgements', 'classic', box(1590, 394, 200, 132)),
      element('pp', 'pp', 'classic', box(1710, 134, 190, 40)),
      element('leaderboard', 'leaderboard', 'classic', box(24, 290, 280, 216)),
      element('player-info', 'playerInfo', 'classic', box(24, 126, 300, 72)),
      element('progress', 'progress', 'classic', box(24, 78, 340, 28)),
    ],
    theme,
  );
}

/** The names of the built-in looks, as `--style-new --from` takes them: the ids without `builtin:`. */
export function builtinLookNames(): string[] {
  return BUILTIN_LAYOUT_PRESETS.map((preset) => preset.id.slice('builtin:'.length));
}

/** The names of the built-in looks as a list for people reads them: the looks (`LOOK_IDS`) first, then the other built-in presets in their order. */
export function builtinLookNamesForText(): string[] {
  const names = builtinLookNames();
  const looks = names.filter((name) => (LOOK_IDS as readonly string[]).includes(name));
  return [...looks, ...names.filter((name) => !looks.includes(name))];
}
