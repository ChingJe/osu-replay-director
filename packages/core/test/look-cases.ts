/**
 * The cases the look checks look at: each card of the built-in looks, each pack of the built-in
 * sets of styles and each built-in thumbnail style, in every state they are checked in (the
 * extreme data set among them). The one list the unit tests (fixed-width and pessimistic text
 * measuring) and the end-to-end checks (the renderer, real fonts) share: a case gives the frame
 * the frame tests resolve, and the request a renderer draws the same case from.
 */
import type { LookRequest, Surface } from '../../../test-support/look-request.ts';
import type { Tier } from '../../../test-support/look-allowlist.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import {
  THUMBNAIL_ARC,
  THUMBNAIL_ARCADE,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
} from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { sceneTimingOf } from '../src/style-packs/scene-timing.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { CHECKED_LOOKS, cardFrame } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { PACK_STATES, appliesTo, checkedPacks, frameIn, stateInputs } from './set-pack-states.ts';
import { optionsOf, thumbnailFrame, thumbnailInputs } from './thumbnail-pack-fixtures.ts';
import { thumbnailStates } from './thumbnail-states.ts';

/** The moments a card is looked at, the first being the one the unit tests look at. */
export const CARD_MOMENTS = ['settle', 'before-exit'] as const;
/** The one moment of a HUD element or a thumbnail. */
const STILL = ['still'] as const;

/** HUD states that are a moment of an animation (rows pass each other, part of a row is out of view). */
const MOVING = new Set(['follow-swap']);

export interface LookCase {
  readonly surface: Surface;
  /** The pack's id. */
  readonly pack: string;
  /** The look of the pack's set (`arc`, `block`, `hairline`, `arcade`), or `other` for a pack of none. */
  readonly look: string;
  /** The kind of the pack (`playerCard`, `leaderboard`, `thumbnail`…): what its states are compared by. */
  readonly kind: string;
  readonly box: { readonly width: number; readonly height: number };
  /** The name of the state. */
  readonly where: string;
  readonly tier: Tier;
  /** The moments of the case, by name; the first is the one the unit tests look at. */
  readonly moments: readonly string[];
  /** The frame of the case at `moment`, its texts measured by `measurer`. */
  frame(measurer: TextMeasurer, moment: string): FrameNode[];
  /** What a renderer draws the case from. */
  readonly request: LookRequest;
}

const tierOf = (state: { readonly extreme?: true }): Tier =>
  state.extreme === true ? 'extreme' : 'ordinary';

const lookOf = (id: string): string => /\.(arc|block|hairline|arcade)$/.exec(id)?.[1] ?? 'other';

/** Every case, in the order of cards, HUD packs and thumbnails. */
export function lookCases(): LookCase[] {
  const cases: LookCase[] = [];
  for (const manifest of CARD_MANIFESTS) {
    const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
    const timing = sceneTimingOf(
      manifest as typeof manifest & { scene: NonNullable<typeof manifest.scene> },
    );
    // A card is looked at settled and just before it leaves: what moves in and out is not meant to
    // be overlap-free.
    for (const state of statesOf(manifest).filter((entry) => entry.time === 'settle')) {
      const times: Record<string, number> = {
        settle: timeOf(state, manifest),
        'before-exit': timing.natural - timing.out - 1,
      };
      cases.push({
        surface: 'card',
        pack: manifest.id,
        look: lookOf(manifest.id),
        kind: manifest.type,
        box: manifest.box,
        where: state.name,
        tier: tierOf(state),
        moments: CARD_MOMENTS,
        frame: (measurer, moment) =>
          cardFrame(manifest, state.data, state.options, times[moment]!, theme, measurer),
        request: {
          surface: 'card',
          pack: manifest.id,
          theme,
          options: state.options,
          data: state.data,
          times,
          length: timing.natural,
        },
      });
    }
  }
  for (const { manifest, theme } of checkedPacks()) {
    for (const state of PACK_STATES.filter(
      (entry) => !MOVING.has(entry.name) && appliesTo(manifest, entry),
    )) {
      const inputs = stateInputs(manifest, state);
      cases.push({
        surface: 'hud',
        pack: manifest.id,
        look: lookOf(manifest.id),
        kind: manifest.type,
        box: manifest.box,
        where: state.name,
        tier: tierOf(state),
        moments: STILL,
        frame: (measurer) => frameIn(manifest, { ...state, measurer }, theme),
        request: {
          surface: 'hud',
          pack: manifest.id,
          theme,
          options: inputs.options,
          values: inputs.values,
          time: inputs.time,
          events: inputs.events,
          tracks: inputs.tracks,
          places: inputs.places,
        },
      });
    }
  }
  for (const set of [THUMBNAIL_ARC, THUMBNAIL_BLOCK, THUMBNAIL_HAIRLINE, THUMBNAIL_ARCADE]) {
    for (const state of thumbnailStates()) {
      cases.push({
        surface: 'thumbnail',
        pack: set.id,
        look: lookOf(set.id),
        kind: set.type,
        box: set.box,
        where: state.name,
        tier: tierOf(state),
        moments: STILL,
        frame: (measurer) => thumbnailFrame(set, {}, state.facts, state.images ?? {}, {}, measurer),
        request: {
          surface: 'thumbnail',
          pack: set.id,
          theme: CLASSIC_THEME,
          options: optionsOf(set.id),
          values: thumbnailInputs(state.facts, state.images ?? {}),
        },
      });
    }
  }
  return cases;
}
