import type { OptionSpec } from './option-schema.ts';

export const LEFT_PLAY_KEY = 'left';
export const SECOND_PLAY = 'second';

/** Which play a comparison has on its left, or above: a choice of the clip, whatever its style. */
export const LEFT_PLAY_OPTION = {
  key: LEFT_PLAY_KEY,
  kind: 'enum',
  label: 'Left or top play',
  default: 'first',
  choices: [
    { value: 'first', label: 'First' },
    { value: SECOND_PLAY, label: 'Second' },
  ],
} satisfies OptionSpec;
