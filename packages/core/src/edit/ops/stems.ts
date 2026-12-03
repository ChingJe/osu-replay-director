/**
 * Changing the levels of game sound clips (`setStems`): the song, the hit sounds and the skin's
 * sounds of each clip named, to one value (`set`) or by the same number of dB (`offset`, which
 * keeps the differences between the clips). Every game sound clip keeps its own levels, so the
 * clips named are the only ones that change.
 */

import { firstProblem, number } from '../../field-checks.ts';
import { VOLUME_LIMITS } from '../limits.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import { fieldName } from './field-names.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetStems = Extract<TimelineEdit, { op: 'setStems' }>;

/** The three levels a game sound clip has. */
const STEM_KEYS = ['musicDb', 'hitsoundsDb', 'effectsDb'] as const;

/** `db` to a tenth of a dB, so that an offset adds no float noise (-6.199999999999999). */
function tenths(db: number): number {
  return Math.round(db * 10) / 10;
}

/** A level kept within what a clip's levels allow. */
function limited(db: number): number {
  return Math.min(VOLUME_LIMITS.gain.max, Math.max(VOLUME_LIMITS.gain.min, db));
}

export function setStems(draft: Draft, edit: SetStems): Outcome {
  const { key } = edit;
  if (!STEM_KEYS.includes(key)) refuse('There is no such game sound level to set');
  if (edit.mode !== 'set' && edit.mode !== 'offset') refuse('A level is set or moved by an offset');
  // An offset can be any distance (it is clamped per clip), a level only what a clip allows.
  const span = VOLUME_LIMITS.gain.max - VOLUME_LIMITS.gain.min;
  const range = edit.mode === 'set' ? VOLUME_LIMITS.gain : { min: -span, max: span };
  const problem = firstProblem(() => number(edit.value, fieldName(key), range.min, range.max));
  if (problem !== null) refuse(`Not a valid ${fieldName(key)}: ${problem}`);
  const ids = listed(draft, edit.clips);
  for (const id of ids) {
    const { clip } = placeOf(draft, id);
    if (clip.kind !== 'gameplayAudio')
      refuse(`${clipName(clip)} is not game sound, so it has no levels`);
  }
  for (const id of ids) {
    const { clip } = touch(draft, id, 'own');
    if (clip.kind !== 'gameplayAudio') continue;
    clip.stems[key] =
      edit.mode === 'set' ? edit.value : limited(tenths(clip.stems[key] + edit.value));
  }
  const first = placeOf(draft, ids[0]!).clip;
  const subject = ids.length === 1 ? `‘${clipName(first)}’` : `${ids.length} clips`;
  // The selection stays as it is: the faders of the mixer act on it.
  return { label: `Set ${fieldName(key)} of ${subject}` };
}
