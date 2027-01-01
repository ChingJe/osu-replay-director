/**
 * What a renderer needs to draw one of the looks the checks look at, as plain data (it goes to a
 * page through Playwright, which carries numbers such as infinity and `undefined` too). The
 * states of the checks are lists of data in the core tests; each is turned into a request, so
 * the unit tests and the end-to-end checks look at the same states and cannot drift apart.
 */
import { pathCursorAt } from '../edit/cursor-reading.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { SceneData } from '../scenes/scene-data.ts';
import { PlaceTimeline } from '../style-packs/run/follow-places.ts';
import { PackPlayData } from '../style-packs/run/play-data.ts';
import type { PackEvent, ValueTrack } from '../style-packs/run/play-data.ts';
import type { ModIconLookup } from '../style-packs/run/mod-icon-items.ts';
import { sceneValues, setSidedValues } from '../style-packs/run/scene-values.ts';
import type { ComparedPlay } from '../style-packs/run/scene-values.ts';
import type { PackCursor } from '../style-packs/run/scope.ts';
import type { Value } from '../style-packs/run/values.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { cursorPathFrom } from './hud-states.ts';
import type { PreviewCursorPath } from './hud-states.ts';

/**
 * The three kinds of surface a built-in style is drawn on.
 *
 * @internal Used by the tests of the looks.
 */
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
  /** The second play, of a card of two. */
  readonly second?: SceneData;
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
  readonly cursor: PreviewCursorPath;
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

/** What a made-up play is compared by at its end: osu!stable counts another score. */
const comparedResult = ({ play }: SceneData): ComparedPlay => ({
  pp: play.pp,
  score: play.client === 'lazer' ? play.score : null,
  failedAt: play.failed?.atMs ?? null,
});

/** What a card's style reads of the play it is of, or of the two (the first on the left). */
export function cardValues(
  { data, second }: Pick<CardRequest, 'data' | 'second'>,
  icons: ModIconLookup | null = null,
  hiddenMods: readonly string[] = [],
): Map<string, Value> {
  const values = sceneValues(data, icons, hiddenMods);
  if (second === undefined) return values;
  const first = new Map(values);
  setSidedValues(values, 'left', first, comparedResult(data));
  const own = sceneValues(second, icons, hiddenMods);
  setSidedValues(values, 'right', own, comparedResult(second));
  return values;
}

/** The play a HUD element's request is drawn in: what happened before it, and its places. */
export function hudPlay(request: HudRequest): PackPlayData {
  const timeline =
    request.places === null
      ? null
      : new PlaceTimeline(request.places.map(([time, place, known]) => ({ time, place, known })));
  return new PackPlayData(
    1,
    new Map(Object.entries(request.events)),
    new Map(Object.entries(request.tracks)),
    null,
    new Map(),
    new Map(),
    timeline === null ? null : () => timeline,
  );
}

/** The cursor a HUD element's request is drawn with (`cursorSmooth` reads its past). */
export function hudCursor(request: HudRequest): PackCursor | null {
  return pathCursorAt(cursorPathFrom(request.cursor), request.time);
}
