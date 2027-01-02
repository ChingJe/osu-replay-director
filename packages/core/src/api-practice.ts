import type { EmptyRequest } from './api.ts';

/**
 * The key of the settings of this computer that holds which tutorials were done, or stopped and
 * where, and whether they are still to be offered: `{ offer: true }` is written at a first start.
 */
export const TUTORIALS_SETTING = 'tutorials';

export interface PracticeChannels {
  'practice.state': { request: EmptyRequest; response: { practising: boolean } };
  /**
   * The page reloads once answered: its next requests reach the practice, a new one each time.
   * Refused while practising, the practice that runs goes on.
   */
  'practice.start': { request: EmptyRequest; response: null };
  /** The page reloads once answered: its next requests reach the user's services. */
  'practice.leave': { request: EmptyRequest; response: null };
}

export const PRACTICE_IPC_CHANNELS = [
  'practice.state',
  'practice.start',
  'practice.leave',
] as const satisfies readonly (keyof PracticeChannels)[];
