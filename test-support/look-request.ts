/**
 * What a renderer needs to draw one of the looks the checks look at, as plain data (it goes to a
 * page through Playwright, which carries numbers such as infinity and `undefined` too). The
 * states of the checks are lists of data in the core tests; each is turned into a request, so
 * the unit tests and the end-to-end checks look at the same states and cannot drift apart.
 */
import type { OptionValues } from '../packages/core/src/styles/option-schema.ts';
import type { SceneData } from '../packages/core/src/scenes/scene-data.ts';
import type { PackEvent, ValueTrack } from '../packages/core/src/style-packs/run/play-data.ts';
import type { Value } from '../packages/core/src/style-packs/run/values.ts';
import type { ComponentTheme } from '../packages/core/src/theme/theme.ts';

/** The three kinds of surface a built-in style is drawn on. */
export type Surface = 'card' | 'hud' | 'thumbnail';

interface Common {
  /** The id of the built-in pack. */
  readonly pack: string;
  readonly theme: Readonly<ComponentTheme>;
  readonly options: OptionValues;
}

/** A card at moments of its own time. */
export interface CardRequest extends Common {
  readonly surface: 'card';
  readonly data: SceneData;
  /** The moments, by name, as ms of the card's own time. */
  readonly times: Readonly<Record<string, number>>;
  /** The card's natural length, ms (the clip the card is drawn in is as long). */
  readonly length: number;
}

/** An element of the HUD in a state of the play. */
export interface HudRequest extends Common {
  readonly surface: 'hud';
  readonly values: Readonly<Record<string, Value>>;
  /** The time of the frame, ms. */
  readonly time: number;
  /** What happened before it, by name (beatmap ms). */
  readonly events: Readonly<Record<string, readonly PackEvent[]>>;
  readonly tracks: Readonly<Record<string, ValueTrack>>;
  /**
   * When the play's row takes a place on the leaderboard (beatmap ms, how many scores are above it,
   * whether the place is known), for a leaderboard that follows the play; null for none.
   */
  readonly places: readonly (readonly [time: number, place: number, known: boolean])[] | null;
}

/** A thumbnail style for the facts of a play. */
export interface ThumbnailRequest extends Common {
  readonly surface: 'thumbnail';
  readonly values: Readonly<Record<string, Value>>;
}

export type LookRequest = CardRequest | HudRequest | ThumbnailRequest;

/** The one moment of a HUD element or a thumbnail. */
const STILL = 'still';

/**
 * The moments a request is drawn at, by name: a card's own (the keys of its `times`, the first
 * being the one the unit tests look at), or the one moment of the other surfaces.
 */
export function momentsOf(request: LookRequest): string[] {
  return request.surface === 'card' ? Object.keys(request.times) : [STILL];
}
