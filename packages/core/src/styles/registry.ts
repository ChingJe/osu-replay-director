/**
 * The style registry: every style an element type (or a scene) can be drawn in, as data. A
 * style is an entry `{ id, type, name, options, needs }`; the renderer keeps a drawing factory
 * for each id (web side), so adding a style is one entry here and one module there, and stored
 * data never changes shape: layouts store a `styleId` and option values.
 *
 * Style ids are `<namespace>:<type>.<name>`. The application's own styles are in the `builtin`
 * namespace (`builtin:pp.classic`); style packs the user installs have their own
 * namespaces. An id the registry does not know (a layout preset made by a newer version, a pack
 * that is not installed) falls back to its type's default style, with a
 * warning (see {@link resolveStyle}).
 */

import type { SceneKind } from '../scene-kinds.ts';
import { ELEMENT_TYPE_INFO, isElementType } from './element-types.ts';
import type { StyledType, ThumbnailType } from './element-types.ts';
import { isPlainObject } from '../field-checks.ts';
import { LEFT_PLAY_KEY } from './comparison-option.ts';
import type { FrameShape } from './reference-frame.ts';
import { schemaProblem } from './option-schema.ts';
import type { OptionSchema } from './option-schema.ts';
import type { BeatmapField } from './beatmap-overrides.ts';
import type { PlayerField } from './player-overrides.ts';

/** `<namespace>:<type>.<name>`; the namespace of the application's own styles is `builtin`. */
export const STYLE_ID = /^[a-z][a-z0-9-]{0,31}:[a-z][a-zA-Z0-9]{0,31}\.[a-z0-9][a-z0-9-]{0,47}$/;

/**
 * What a style needs to be drawn, so that an export loads only what its visible elements use:
 * `skin` (the skin's images and fonts), `performance` (the pp calculator: pp, stars, strains),
 * `online` (the osu! API: the leaderboard, the player's profile), `keys` (the key presses),
 * `hits` (the judgements as they happen), `board` (the play's place on a leaderboard, which the
 * style's own board data ranks: see `board-query.ts`).
 */
export const STYLE_NEEDS = ['skin', 'performance', 'online', 'keys', 'hits', 'board'] as const;
export type StyleNeed = (typeof STYLE_NEEDS)[number];

/** What an installed style pack tells about itself (the install summary and the pack's panel). */
export interface StylePackInfo {
  /** The SHA-256 of the `.ordstyle` file: the pack's content, and where it is stored. */
  sha256: string;
  version: string;
  author: string;
  license: string;
  description: string | null;
  notice: string | null;
  /** The licence the pack declares for each font it carries. */
  fonts: { family: string; license: string }[];
}

/**
 * What a style pack reads of the items of its lists, noted while the pack is checked. It says
 * which values of a row of scores (a leaderboard's rows, the player's best scores) the style can
 * show, from the pack alone: the values of its options and the data of a play change nothing.
 */
export interface StyleReads {
  /**
   * The names read in the items of each list, as written (`item.score.total`) and sorted, by the
   * list value the items come from (`leaderboard.rows`). A list whose items nothing reads a
   * field of is absent.
   */
  items: Readonly<Record<string, readonly string[]>>;
  /** Whether it reads the mods of the player's best scores (`online.topPlays.mods`) anywhere. */
  topPlayMods: boolean;
  /** Whether it reads the mods of a leaderboard's rows (`leaderboard.rowMods`) anywhere. */
  rowMods: boolean;
  /** Whether it reads `scene.finalTag` anywhere; absent: it does not. */
  finalTag?: true;
}

export interface StyleDefinition {
  id: string;
  type: StyledType;
  /** English, for the style picker. */
  name: string;
  options: OptionSchema;
  needs: readonly StyleNeed[];
  /**
   * The player values the style reads (its name, its pictures, the figures of the profile), found
   * in what it reads: the fields a clip drawn in it can override. Absent or empty: it reads none.
   */
  players?: readonly PlayerField[];
  /** The website's beatmap values the style shows, found and used as `players`. */
  beatmapFields?: readonly BeatmapField[];
  /**
   * What the style reads of the items of its lists. Every style that is a style pack has it (the
   * application's own packs too); a style the renderer draws itself has none.
   */
  reads?: StyleReads;
  /** Absent: made for horizontal videos. */
  orientation?: 'vertical';
  /** A card for videos of two plays; absent: of one. */
  plays?: 2;
  /** Set for the style of an installed style pack; the application's own styles have none. */
  pack?: StylePackInfo;
}

/** The default style of each scene, and of the thumbnail. */
const OTHER_DEFAULT_STYLES: Readonly<Record<SceneKind | ThumbnailType, string>> = {
  playerCard: 'builtin:playerCard.arc',
  beatmapCard: 'builtin:beatmapCard.arc',
  results: 'builtin:results.arc',
  thumbnail: 'builtin:thumbnail.arc',
};

/** The id of the style a type falls back to (it may not be registered yet). */
export function defaultStyleId(type: StyledType): string {
  return isElementType(type) ? ELEMENT_TYPE_INFO[type].defaultStyle : OTHER_DEFAULT_STYLES[type];
}

/** The type part of a style id (`pp` of `builtin:pp.classic`); null when it is not an id. */
export function styleIdType(id: string): string | null {
  if (!STYLE_ID.test(id)) return null;
  return id.slice(id.indexOf(':') + 1, id.indexOf('.'));
}

export interface StyleRegistry {
  readonly styles: readonly StyleDefinition[];
  get(id: string): StyleDefinition | undefined;
  /** The styles of a type, in registration order. */
  stylesOf(type: StyledType): StyleDefinition[];
  /** The type's default style; null when it is not registered (the type has no style yet). */
  defaultOf(type: StyledType): StyleDefinition | null;
}

/**
 * A registry of `definitions`. Throws when one is malformed (an id not of the id form or not
 * naming its type, an id listed twice): a programming error. The options are not looked at: those
 * of a built-in style are worked out when they are first read, and the tests check them.
 */
export function createStyleRegistry(definitions: readonly StyleDefinition[]): StyleRegistry {
  const byId = new Map<string, StyleDefinition>();
  for (const style of definitions) {
    if (styleIdType(style.id) !== style.type) {
      throw new Error(`Style ${style.id} is not an id of a ${style.type} style`);
    }
    if (byId.has(style.id)) throw new Error(`Style ${style.id} is registered twice`);
    byId.set(style.id, style);
  }
  const styles = [...definitions];
  return {
    styles,
    get: (id) => byId.get(id),
    stylesOf: (type) => styles.filter((style) => style.type === type),
    defaultOf: (type) => byId.get(defaultStyleId(type)) ?? null,
  };
}

/**
 * `base` and the styles of installed packs in one registry, the packs after the application's
 * own styles. Throws like {@link createStyleRegistry}, and for a pack whose options are unsound; a
 * pack in the `builtin` namespace, or with the id of another style, is a programming error here
 * (the installer refuses them).
 */
export function registryWithPacks(
  base: StyleRegistry,
  packs: readonly StyleDefinition[],
): StyleRegistry {
  for (const style of packs) {
    const problem = schemaProblem(style.options);
    if (problem !== null) throw new Error(`Style ${style.id}: ${problem}`);
  }
  return createStyleRegistry([...base.styles, ...packs]);
}

/**
 * Why a stored style was not used: the registry does not know it (`unknown`), or it is a style
 * of another type (`wrongType`). `fallback` is the style used instead; null when the type has no
 * style yet (the element is not drawn).
 */
export interface StyleWarning {
  problem: 'unknown' | 'wrongType';
  styleId: string;
  type: StyledType;
  fallback: string | null;
}

/**
 * What a clip stores besides its style, as far as it decides what it is drawn in without it: its
 * options say whether it is of two plays, and `shape` is the shape of the video it is in.
 */
export interface StyleOwner {
  readonly options: unknown;
  readonly shape: FrameShape;
}

/** A clip's stored style with what decides its stand-in. */
export interface StyledOwner extends StyleOwner {
  readonly type: StyledType;
  readonly styleId: string;
}

/** The style of a clip whose own is not there: the type's default, or for a card of two plays the one of two. */
function standIn(
  registry: StyleRegistry,
  type: StyledType,
  { options, shape }: StyleOwner,
): StyleDefinition | null {
  const ofTwo = isPlainObject(options) && Object.hasOwn(options, LEFT_PLAY_KEY);
  const pair = `${defaultStyleId(type)}-pair${shape === 'vertical' ? '-vertical' : ''}`;
  return (ofTwo ? registry.get(pair) : undefined) ?? registry.defaultOf(type);
}

/** The style `styleId` when `registry` has it as a style of `type`; null when a stand-in would be drawn. */
export function registeredStyle(
  registry: StyleRegistry,
  type: StyledType,
  styleId: string,
): StyleDefinition | null {
  const style = registry.get(styleId);
  return style !== undefined && style.type === type ? style : null;
}

/**
 * The style an element of `type` stored as `styleId` is drawn in, and why if it is another.
 * Resolving stored element clips (`resolveClipLooks`) resolves against every style this version has; the
 * renderer resolves against those it draws.
 */
export function resolveStyle(
  registry: StyleRegistry,
  type: StyledType,
  styleId: string,
  owner: StyleOwner,
): { style: StyleDefinition | null; warning: StyleWarning | null } {
  const style = registeredStyle(registry, type, styleId);
  if (style !== null) return { style, warning: null };
  const fallback = standIn(registry, type, owner);
  return {
    style: fallback,
    warning: {
      problem: registry.get(styleId) === undefined ? 'unknown' : 'wrongType',
      styleId,
      type,
      fallback: fallback?.id ?? null,
    },
  };
}
