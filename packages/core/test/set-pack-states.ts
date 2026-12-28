/**
 * The states a pack of a set of styles is looked at in, for the frame snapshots and the coverage
 * checks: a play in the middle, a low health, just after a combo break, on a beat of kiai, with
 * no osu! API, with no pp calculation, with the hit error panel off, at both ends of the strain
 * graph and with a full leaderboard. Every value is made up
 * (names, ranks and numbers belong to no one). Every set of `SETS` is checked in the same states:
 * a set added there needs nothing more here.
 */
import { HEALTH_AVATAR } from '../src/style-packs/builtin/health-avatar.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import {
  SETS,
  SET_MANIFESTS,
  VARIANT_MANIFESTS,
  setManifests,
  variantManifests,
} from '../src/style-packs/builtin/sets/index.ts';
import { THUMBNAIL_MANIFESTS } from '../src/style-packs/builtin/thumbnails/index.ts';
import type { SetTokens } from '../src/style-packs/builtin/sets/token-types.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import { PlaceTimeline } from '../src/style-packs/run/follow-places.ts';
import type { PackEvent } from '../src/style-packs/run/play-data.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import {
  PACK_STATES,
  TIME,
  appliesTo,
  longBoard,
  middle,
  stateInputs,
} from '../src/style-folders/hud-states.ts';
import type { PackState } from '../src/style-folders/hud-states.ts';
import { themeValues } from './builtin-pack-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

// The states are data the command that draws a folder of styles uses as well: they live in the
// package, and the tests that look at them import them from here.
export { PACK_STATES, appliesTo, longBoard, stateInputs };
export type { PackState };

/** The sets that are checked, all of `SETS`: their tokens and the theme they come with. */
export const CHECKED_SETS: readonly { tokens: SetTokens; theme: Readonly<ComponentTheme> }[] =
  SETS.map((tokens) => ({ tokens, theme: tokens.theme }));

/**
 * `state` with the number settings kept within the range `manifest` declares for them. A state
 * asks for the most rows a leaderboard can have; a style that can have fewer is given its most
 * (the settings of a style are never outside its range in the application).
 */
export function withinRange(manifest: StylePackManifest, state: PackState): PackState {
  if (state.params === undefined) return state;
  const params = Object.fromEntries(
    Object.entries(state.params).map(([key, value]) => {
      const param = (manifest.params ?? []).find((entry) => entry.key === key);
      return [
        key,
        param?.kind === 'number' && typeof value === 'number'
          ? Math.min(param.max, Math.max(param.min, value))
          : value,
      ];
    }),
  );
  return { ...state, params };
}

/** What a pack's parameters are, from their defaults and the state's settings. */
export function paramsOf(
  manifest: StylePackManifest,
  theme: Readonly<ComponentTheme>,
  state: PackState,
): Record<string, Value> {
  const roles: Record<string, string> = {
    accent: theme.accent,
    text: theme.colours.text,
    muted: theme.colours.muted,
    surface: theme.colours.surface,
  };
  const params: Record<string, Value> = {};
  for (const param of manifest.params ?? []) {
    if (param.kind === 'colour')
      params[param.key] = colourOfHex(roles[param.default] ?? param.default);
    // The states draw the first rows of a leaderboard unless one asks to follow the play.
    else if (param.key === 'listMode') params[param.key] = 'top';
    else params[param.key] = param.default as Value;
  }
  return { ...params, ...state.params };
}

/** The places of the play's row `state` gives a leaderboard that follows (none: a still picture). */
function placesOf(state: PackState): (() => PlaceTimeline | null) | null {
  if (state.places === undefined) return null;
  if (typeof state.places === 'function') return state.places;
  const timeline = new PlaceTimeline(
    state.places.map(([time, place, known = true]) => ({ time, place, known })),
  );
  return () => timeline;
}

/** Freezes `value` and all it holds: a frame that wrote into it would change every later one. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const held of Object.values(value)) frozen(held);
    Object.freeze(value);
  }
  return value;
}

const MIDDLE = frozen(middle());

/** The frame of `manifest` in `state`, at a time of the state's or the middle of the play. */
export function frameIn(
  manifest: StylePackManifest,
  state: PackState,
  theme: Readonly<ComponentTheme>,
  time: number = state.time ?? TIME,
  events: Record<string, PackEvent[]> = state.events ?? {},
): FrameNode[] {
  const values = { ...MIDDLE, ...state.values, time, beatmapTime: time };
  return frameOf(manifest, {
    values,
    params: paramsOf(manifest, theme, state),
    theme: themeValues(theme),
    time,
    ...(state.measurer === undefined ? {} : { measurer: state.measurer }),
    ...(state.box === undefined ? {} : { box: state.box }),
    play: new PackPlayData(
      1,
      new Map(Object.entries(events)),
      new Map(Object.entries(state.tracks ?? {})),
      null,
      new Map(),
      new Map(),
      placesOf(state),
    ),
  });
}

/** A pack that is checked: its manifest and the theme it is drawn in. */
export interface CheckedPack {
  readonly manifest: StylePackManifest;
  readonly theme: Readonly<ComponentTheme>;
}

/**
 * The packs of every checked set and of its optional styles, with the standalone pack that comes
 * with them.
 */
export function checkedPacks(): CheckedPack[] {
  const packs: CheckedPack[] = CHECKED_SETS.flatMap(({ tokens, theme }) =>
    [...setManifests(tokens), ...variantManifests(tokens)].map((manifest) => ({ manifest, theme })),
  );
  return [{ manifest: HEALTH_AVATAR, theme: CLASSIC_THEME }, ...packs];
}

/** Whether a pack's text is spaced by the theme: it reads `theme.letterSpacing`. */
export function readsThemeSpacing(manifest: StylePackManifest): boolean {
  return JSON.stringify(manifest).includes('theme.letterSpacing');
}

/**
 * The standalone built-in styles (the ones that are not a card, a thumbnail or a pack of a set)
 * that read the theme's letter spacing, found by the name they read, so that a style added later
 * is looked at without being listed. Each is in the theme its built-in layout preset draws it
 * with: the pp of Stable+ in the classic theme, every other in the Showcase's.
 */
export function spacedStandalonePacks(): CheckedPack[] {
  const owned = new Set(
    [...SET_MANIFESTS, ...VARIANT_MANIFESTS, ...CARD_MANIFESTS, ...THUMBNAIL_MANIFESTS].map(
      (manifest) => manifest.id,
    ),
  );
  return BUILTIN_PACKS.map((pack) => pack.manifest)
    .filter((manifest) => !owned.has(manifest.id) && readsThemeSpacing(manifest))
    .map((manifest) => ({
      manifest,
      theme: manifest.id === 'builtin:pp.plain' ? CLASSIC_THEME : DIRECTOR_THEME,
    }));
}
