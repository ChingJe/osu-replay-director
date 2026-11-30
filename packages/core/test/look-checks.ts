/**
 * Every frame the text box checks look at: each card of the built-in looks, each pack of the
 * built-in sets of styles and each built-in thumbnail style, in all its states (the extreme data
 * set among them), measured with the fixed-width font of the frame tests and with a pessimistic
 * one, and what the checker says of each.
 */
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { TextReport } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import {
  THUMBNAIL_ARC,
  THUMBNAIL_ARCADE,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
} from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { CHECKED_LOOKS, cardFrame } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { PACK_STATES, appliesTo, checkedPacks, frameIn } from './set-pack-states.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { thumbnailStates } from './thumbnail-states.ts';

export type MeasurerName = 'fixed-width' | 'pessimistic';
/** Whether a state is one of the extreme data set or an ordinary one. */
export type Tier = 'ordinary' | 'extreme';

const MEASURERS: readonly (readonly [MeasurerName, TextMeasurer])[] = [
  ['fixed-width', MEASURER],
  ['pessimistic', PESSIMISTIC_MEASURER],
];

/** HUD states that are a moment of an animation (rows pass each other, part of a row is out of view). */
const MOVING = new Set(['follow-swap']);

/** One frame checked: where it is from, and what the checker says. */
export interface Checked {
  readonly pack: string;
  readonly where: string;
  readonly measurer: MeasurerName;
  readonly tier: Tier;
  readonly report: TextReport;
}

/** Every frame of every surface, checked with every measurer. */
export function checkAll(): Checked[] {
  const found: Checked[] = [];
  const add = (
    pack: string,
    where: string,
    tier: Tier,
    measurer: MeasurerName,
    frame: Parameters<typeof checkTextBoxes>[0],
    box: { width: number; height: number },
  ): void => {
    found.push({ pack, where, tier, measurer, report: checkTextBoxes(frame, box) });
  };
  for (const [measurerName, measurer] of MEASURERS) {
    const tierOf = (state: { extreme?: true }): Tier =>
      state.extreme === true ? 'extreme' : 'ordinary';
    for (const manifest of CARD_MANIFESTS) {
      const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
      // A card is looked at settled: what moves in and out is not meant to be overlap-free.
      for (const state of statesOf(manifest).filter((entry) => entry.time === 'settle')) {
        const frame = cardFrame(
          manifest,
          state.data,
          state.options,
          timeOf(state, manifest),
          theme,
          measurer,
        );
        add(manifest.id, state.name, tierOf(state), measurerName, frame, manifest.box);
      }
    }
    for (const { manifest, theme } of checkedPacks()) {
      for (const state of PACK_STATES.filter(
        (entry) => !MOVING.has(entry.name) && appliesTo(manifest, entry),
      )) {
        add(
          manifest.id,
          state.name,
          tierOf(state),
          measurerName,
          frameIn(manifest, { ...state, measurer }, theme),
          manifest.box,
        );
      }
    }
    for (const set of [THUMBNAIL_ARC, THUMBNAIL_BLOCK, THUMBNAIL_HAIRLINE, THUMBNAIL_ARCADE]) {
      for (const state of thumbnailStates()) {
        const frame = thumbnailFrame(set, {}, state.facts, state.images ?? {}, {}, measurer);
        add(set.id, state.name, tierOf(state), measurerName, frame, set.box);
      }
    }
  }
  return found;
}
