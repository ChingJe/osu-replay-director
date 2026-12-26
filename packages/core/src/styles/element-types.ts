/**
 * The kinds of elements a video's layout is made of. An element is a **type** (what it shows:
 * the score, the pp, the leaderboard…) drawn in a **style** (how it looks; see `registry.ts`).
 * Several elements may share a type (the skin's score and the application's score are two
 * elements of type `score` in different styles).
 */

import type { SceneKind } from '../scene-kinds.ts';

export const ELEMENT_TYPES = [
  'playfield',
  'score',
  'accuracy',
  'combo',
  'pp',
  'stars',
  'bpm',
  'keys',
  'hitError',
  'judgements',
  'health',
  'progress',
  'strainGraph',
  'leaderboard',
  'playerInfo',
  'mapInfo',
  'mods',
  'character',
  'comparison',
  'skip',
  'countdown',
  'text',
  'image',
  'video',
] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];

/**
 * The type of the style of a thumbnail: the picture that is made for a video's publication, a
 * still of 1280 × 720. The style is what is drawn under the layers the user adds.
 */
export const THUMBNAIL_TYPE = 'thumbnail';
export type ThumbnailType = typeof THUMBNAIL_TYPE;

/**
 * What can have a style: an element type, a scene (the scene's style is its card: which
 * elements it has and where; see `style-packs/scene-styles.ts`), or the thumbnail. The three lists
 * share no name.
 */
export type StyledType = ElementType | SceneKind | ThumbnailType;

/**
 * Where an element type belongs in the library: `gameplay` (the playfield), `hud` (what the
 * game shows during play: counters, keys, the skip button), `info` (the application's
 * information widgets), `custom` (what the user adds: text, pictures, videos).
 */
export type ElementGroup = 'gameplay' | 'hud' | 'info' | 'custom';

export interface ElementTypeInfo {
  /** English, for the library and the layers. */
  name: string;
  group: ElementGroup;
  /**
   * The style an element of the type falls back to when its own is not known (a layout preset made
   * by another version, a style not implemented yet). A type none of whose styles exist yet has
   * no fallback; its elements are not drawn, with a warning.
   */
  defaultStyle: string;
  /**
   * How the editor resizes it: `uniform` keeps the proportions (corner handles only); `free`
   * lets the edges stretch it.
   */
  sizing: 'uniform' | 'free';
  /** Whether the user adds and deletes elements of the type (built-in elements are hidden). */
  userAdded: boolean;
}

function hud(
  name: string,
  type: string,
  sizing: ElementTypeInfo['sizing'] = 'uniform',
): ElementTypeInfo {
  return {
    name,
    group: 'hud',
    defaultStyle: `builtin:${type}.classic`,
    sizing,
    userAdded: false,
  };
}

function info(name: string, type: string): ElementTypeInfo {
  return { ...hud(name, type, 'free'), group: 'info' };
}

function custom(name: string, defaultStyle: string): ElementTypeInfo {
  return {
    name,
    group: 'custom',
    defaultStyle,
    sizing: 'free',
    userAdded: true,
  };
}

export const ELEMENT_TYPE_INFO: Readonly<Record<ElementType, Readonly<ElementTypeInfo>>> = {
  playfield: {
    name: 'Playfield',
    group: 'gameplay',
    defaultStyle: 'builtin:playfield.stable',
    sizing: 'uniform',
    userAdded: false,
  },
  score: hud('Score', 'score'),
  accuracy: hud('Accuracy', 'accuracy'),
  combo: hud('Combo', 'combo'),
  pp: info('pp counter', 'pp'),
  stars: info('Star rating', 'stars'),
  bpm: info('BPM', 'bpm'),
  keys: hud('Key overlay', 'keys', 'free'),
  hitError: {
    ...hud('Hit error', 'hitError', 'free'),
    defaultStyle: 'builtin:hitError.game',
  },
  judgements: hud('Judgement counts', 'judgements'),
  health: hud('Health bar', 'health', 'free'),
  progress: hud('Song progress', 'progress', 'free'),
  strainGraph: info('Strain graph', 'strainGraph'),
  leaderboard: info('Leaderboard', 'leaderboard'),
  playerInfo: info('Player info', 'playerInfo'),
  mapInfo: { ...info('Map info bar', 'mapInfo'), defaultStyle: 'builtin:mapInfo.broadcast' },
  mods: { ...info('Mods', 'mods'), defaultStyle: 'builtin:mods.arc' },
  character: {
    ...info('Character', 'character'),
    defaultStyle: 'builtin:character.ink',
    sizing: 'uniform',
  },
  comparison: {
    ...info('Comparison', 'comparison'),
    defaultStyle: 'builtin:comparison.arc',
    sizing: 'uniform',
  },
  skip: { ...hud('Skip button', 'skip'), defaultStyle: 'builtin:skip.skin' },
  countdown: hud('Countdown', 'countdown'),
  text: custom('Text', 'builtin:text.plain'),
  image: custom('Image', 'builtin:image.plain'),
  video: custom('Video', 'builtin:video.plain'),
};

export function isElementType(value: unknown): value is ElementType {
  return typeof value === 'string' && (ELEMENT_TYPES as readonly string[]).includes(value);
}
