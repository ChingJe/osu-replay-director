/**
 * The cases the look checks look at: each card of the built-in looks, each pack of the built-in
 * sets of styles and each built-in thumbnail style, in every state they are checked in (the
 * extreme data set among them). The one list the unit tests (fixed-width and pessimistic text
 * measuring) and the end-to-end checks (the renderer, real fonts) share: a case gives the frame
 * the frame tests resolve, and the request a renderer draws the same case from.
 */
import { momentsOf } from '../../../test-support/look-request.ts';
import type { LookRequest, Surface } from '../../../test-support/look-request.ts';
import type { Tier } from '../../../test-support/look-allowlist.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { THUMBNAIL_BY_LOOK } from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { sceneTimingOf } from '../src/style-packs/scene-timing.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { cardFrame, lookOfCard } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import type { CardState } from './card-pack-states.ts';
import {
  PACK_STATES,
  appliesTo,
  checkedPacks,
  frameIn,
  spacedStandalonePacks,
  stateInputs,
  withinRange,
} from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import {
  optionsOf,
  ownThemeOf,
  thumbnailFrame,
  thumbnailInputs,
} from './thumbnail-pack-fixtures.ts';
import { thumbnailStates } from './thumbnail-states.ts';
import type { ThumbnailState } from './thumbnail-states.ts';
import { lookOfPack } from '../../../test-support/look-of-pack.ts';

/** HUD states that are a moment of an animation (rows pass each other, part of a row is out of view). */
const MOVING = new Set(['follow-swap']);

export interface LookCase {
  readonly surface: Surface;
  /** The pack's id. */
  readonly pack: string;
  /** The look of the pack's set (a look id), or `other` for a pack of none. */
  readonly look: string;
  /** The kind of the pack (`playerCard`, `leaderboard`, `thumbnail`…): what its states are compared by. */
  readonly kind: string;
  readonly box: { readonly width: number; readonly height: number };
  /** The name of the state. */
  readonly where: string;
  readonly tier: Tier;
  /** The moments of the case, by name (those of its request); the first is the one the unit tests look at. */
  readonly moments: readonly string[];
  /** The frame of the case at `moment`, its texts measured by `measurer`. */
  frame(measurer: TextMeasurer, moment: string): FrameNode[];
  /** What a renderer draws the case from. */
  readonly request: LookRequest;
}

const tierOf = (state: { readonly extreme?: true }): Tier =>
  state.extreme === true ? 'extreme' : 'ordinary';

/** The look a pack's id ends with (a look id), or `other`. */
const lookOf = (id: string): string => lookOfPack(id) ?? 'other';

/** The states the cases are made in: those of the card packs, the HUD packs and the thumbnail styles. */
export interface LookStates {
  /** The states a card pack is looked at in; only the settled ones are used. */
  card(manifest: StylePackManifest): readonly CardState[];
  readonly hud: readonly PackState[];
  thumbnail(): readonly ThumbnailState[];
}

/** The states the unit tests and the end-to-end checks look at: the made-up plays and the extreme data set. */
const DEFAULT_LOOK_STATES: LookStates = {
  card: statesOf,
  hud: PACK_STATES,
  thumbnail: thumbnailStates,
};

/**
 * Every case, in the order of cards, HUD packs and thumbnails. `adapt` gives the theme a card or a
 * HUD pack or a thumbnail is drawn in from the one of its look (the look's own when left out);
 * it is given the pack's id too. `dress` changes the manifest of a card or a HUD pack the frames
 * are drawn from (a test of what a property does takes it out). `states` are the states the packs
 * are drawn in.
 */
export function lookCases(
  adapt: (theme: ComponentTheme, pack: string) => ComponentTheme = (theme) => theme,
  dress: (manifest: StylePackManifest) => StylePackManifest = (manifest) => manifest,
  states: LookStates = DEFAULT_LOOK_STATES,
): LookCase[] {
  const cases: LookCase[] = [];
  // A request is built when first read: most callers filter most cases away, and the values of a
  // HUD state are the dear part.
  const add = (build: () => LookRequest, rest: Omit<LookCase, 'request' | 'moments'>): void => {
    let built: LookRequest | undefined;
    const request = (): LookRequest => (built ??= build());
    cases.push({
      ...rest,
      get request() {
        return request();
      },
      get moments() {
        return momentsOf(request());
      },
    });
  };
  for (const manifest of CARD_MANIFESTS) {
    const own = lookOfCard(manifest.id).theme;
    const theme = adapt(own, manifest.id);
    const dressed = dress(manifest);
    const timing = sceneTimingOf(
      manifest as typeof manifest & { scene: NonNullable<typeof manifest.scene> },
    );
    // A card is looked at settled and just before it leaves: what moves in and out is not meant to
    // be overlap-free.
    for (const state of states.card(manifest).filter((entry) => entry.time === 'settle')) {
      // The first moment is the one the unit tests look at.
      const times: Record<string, number> = {
        settle: timeOf(state, manifest),
        'before-exit': timing.natural - timing.out - 1,
      };
      add(
        () => ({
          surface: 'card',
          pack: manifest.id,
          theme,
          options: state.options,
          data: state.data,
          ...(state.second === undefined ? {} : { second: state.second }),
          times,
          length: timing.natural,
        }),
        {
          surface: 'card',
          pack: manifest.id,
          look: lookOf(manifest.id),
          kind: manifest.type,
          box: manifest.box,
          where: state.name,
          tier: tierOf(state),
          frame: (measurer, moment) =>
            cardFrame(dressed, state, state.options, times[moment]!, theme, measurer),
        },
      );
    }
  }
  for (const { manifest, theme: own } of [...checkedPacks(), ...spacedStandalonePacks()]) {
    const theme = adapt(own, manifest.id);
    const dressed = dress(manifest);
    for (const asked of states.hud.filter(
      (entry) => !MOVING.has(entry.name) && appliesTo(manifest, entry),
    )) {
      const state = withinRange(manifest, asked);
      add(
        () => {
          const inputs = stateInputs(manifest, state);
          return {
            surface: 'hud',
            pack: manifest.id,
            theme,
            options: inputs.options,
            values: inputs.values,
            time: inputs.time,
            events: inputs.events,
            tracks: inputs.tracks,
            places: inputs.places,
            cursor: inputs.cursor,
          };
        },
        {
          surface: 'hud',
          pack: manifest.id,
          look: lookOf(manifest.id),
          kind: manifest.type,
          box: manifest.box,
          where: state.name,
          tier: tierOf(state),
          frame: (measurer) => frameIn(dressed, { ...state, measurer }, theme),
        },
      );
    }
  }
  for (const set of LOOK_IDS.map((id) => THUMBNAIL_BY_LOOK[id])) {
    // A set's thumbnail is drawn in its own set's theme, as the layout preset of the set has it.
    const theme = adapt(ownThemeOf(set.id)!, set.id);
    const dressed = dress(set);
    for (const state of states.thumbnail()) {
      add(
        () => ({
          surface: 'thumbnail',
          pack: set.id,
          theme,
          options: optionsOf(set.id),
          values: thumbnailInputs(state.facts, state.images ?? {}),
        }),
        {
          surface: 'thumbnail',
          pack: set.id,
          look: lookOf(set.id),
          kind: set.type,
          box: set.box,
          where: state.name,
          tier: tierOf(state),
          frame: (measurer) =>
            thumbnailFrame(dressed, {}, state.facts, state.images ?? {}, {}, measurer, null, theme),
        },
      );
    }
  }
  return cases;
}
