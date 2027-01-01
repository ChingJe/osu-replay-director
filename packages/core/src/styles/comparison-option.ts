import type { OptionSpec } from './option-schema.ts';

/** No style of a pack can have an option of this name: what has it in a saved file is of two plays. */
export const LEFT_PLAY_KEY = 'left-play';
export const FIRST_PLAY = 'first';
export const SECOND_PLAY = 'second';
/** Which side of the frame a style of one play is drawn out from. */
export const SIDE_KEY = 'side';
/** What says which play stands where in a video of two: no matter of the look. */
export const SIDE_KEYS: readonly string[] = [SIDE_KEY, LEFT_PLAY_KEY];
/** What a comparison compares: chosen on the clip, and kept for another style of it. */
export const COMPARE_KEY = 'compare';

/** Which play a comparison or a card of two plays has on its left, or above: a choice of the clip, whatever its style. */
export const LEFT_PLAY_OPTION = {
  key: LEFT_PLAY_KEY,
  kind: 'enum',
  label: 'Left or top play',
  default: FIRST_PLAY,
  choices: [
    { value: FIRST_PLAY, label: 'First' },
    { value: SECOND_PLAY, label: 'Second' },
  ],
} satisfies OptionSpec;
