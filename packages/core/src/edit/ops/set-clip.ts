/**
 * Setting the fields of a clip that the properties panel offers (`ClipPatch`): its name, what an
 * element that reads the replay shows, its fades, an audio clip's gain, a
 * sound's loop, a failure effect's style, a background clip's dimming and blur.
 */

import { boolean, firstProblem, number, oneOf, text } from '../../field-checks.ts';
import { clipDuration, fitFades, REPLAY_ELEMENT_TYPES } from '../clips.ts';
import { STORYBOARD_FRAMES } from '../edit-timeline.ts';
import { BACKGROUND_LIMITS } from '../../styles/background-limits.ts';
import { NAME_LIMITS, VOLUME_LIMITS } from '../limits.ts';
import { fadeLinkOf } from '../links.ts';
import { FAILURE_STYLES } from '../play-facts.ts';
import { playfieldTimeAt } from '../replay.ts';
import { placeOf, placesOf, quoted, refuse, touch, trackLabel } from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';
import { fieldName, fieldNames } from './field-names.ts';
import type { Outcome } from './outcome.ts';
import type { ClipPatch } from './timeline-edit.ts';

/** Runs a field's check; a failure refuses with the problem. */
function valid<T>(field: string, check: () => T): T {
  let value!: T;
  const problem = firstProblem(() => {
    value = check();
  });
  if (problem !== null) refuse(`Not a valid ${fieldName(field)}: ${problem}`);
  return value;
}

/**
 * Carries a clip's new fade over to the linked clips that start and end with it when the link's
 * fades are linked; the note (for the label) says so when the link's fades are linked but no
 * member covers the same time, and is empty otherwise. Refuses when a member could not hold the
 * same fade beside its other one, or is on a locked track.
 */
function followFade(
  draft: Draft,
  clip: Readonly<AnyClip>,
  field: 'fadeInMs' | 'fadeOutMs',
  ms: number,
): string {
  const joined = fadeLinkOf(draft.tl, clip.id, draft.ctx.frameMs, placesOf(draft));
  if (joined === null) return '';
  if (joined.kind === 'apart') {
    return ' (not linked: no linked clip starts and ends with it)';
  }
  for (const id of joined.clips) {
    const place = placeOf(draft, id);
    const partner = place.clip;
    if (place.track.locked) {
      refuse(
        `${quoted(partner)} is linked to this clip, but ${trackLabel(draft.tl, place.track)} is locked, so its fade cannot follow. Unlock it, unlink the fades, or hold Alt to change only this clip.`,
      );
    }
    // The partner holds as much of the fade as fits beside its other one (it can be a little
    // shorter, within half a frame).
    const length = clipDuration(partner, draft.tl.clockRate);
    const other = field === 'fadeInMs' ? partner.fadeOutMs : partner.fadeInMs;
    const target = touch(draft, id, 'partner').clip;
    target[field] = Math.min(ms, Math.max(0, length - other));
    fitFades(target, length);
  }
  return '';
}

export function setClip(
  draft: Draft,
  edit: { clip: string; patch: ClipPatch; alone: boolean },
): Outcome {
  const fields = Object.entries(edit.patch).filter(([, value]) => value !== undefined);
  if (fields.length === 0) refuse('Nothing to change');
  const { clip } = touch(draft, edit.clip, 'own');
  const before = quoted(clip);
  const only = (kind: string, ok: boolean, field: string): void => {
    if (!ok) refuse(`${before} is not ${kind}, so it has no ${fieldName(field)}`);
  };
  let label = `Set ${fieldNames(fields.map(([field]) => field))} of ${before}`;
  // Said in the label when a fade could not go to the linked partner.
  let note = '';
  for (const [field, value] of fields) {
    switch (field) {
      case 'name':
        clip.name =
          value === null ? null : valid('name', () => text(value, 'name', NAME_LIMITS.clip, 0));
        label = `Rename ${before}`;
        break;
      case 'source': {
        only(
          'an element that reads the replay',
          clip.kind === 'element' && REPLAY_ELEMENT_TYPES.includes(clip.type),
          'source',
        );
        if (clip.kind !== 'element') break;
        const source = valid('source', () => oneOf(value, 'source', ['replay', 'result']));
        if (source === 'result') {
          clip.replay = null;
        } else {
          // From the replay at the playfield's moment, kept so that the clip ends inside the replay
          // when it fits; a clip longer than the replay starts at its start and holds the last
          // state past its end.
          const extent = draft.tl.playExtent;
          const rate = draft.tl.clockRate;
          const reach = clipDuration(clip, rate) * rate;
          const wanted = playfieldTimeAt(draft.tl, clip.start) ?? extent.start;
          clip.replay = {
            inPoint: Math.max(
              extent.start,
              Math.min(Math.max(wanted, extent.start), extent.end - reach),
            ),
          };
        }
        label = `Show the ${source} in ${before}`;
        break;
      }
      case 'gainDb':
        only('an audio clip', 'gainDb' in clip, 'gain');
        if ('gainDb' in clip) {
          clip.gainDb = valid('gainDb', () =>
            number(value, fieldName('gainDb'), VOLUME_LIMITS.gain.min, VOLUME_LIMITS.gain.max),
          );
        }
        break;
      case 'fadeInMs':
      case 'fadeOutMs': {
        const length = clipDuration(clip, draft.tl.clockRate);
        const ms = valid(field, () => number(value, fieldName(field), 0, length));
        const other = field === 'fadeInMs' ? clip.fadeOutMs : clip.fadeInMs;
        if (ms + other > length) refuse('The two fades together cannot be longer than the clip');
        clip[field] = ms;
        fitFades(clip, length);
        if (!edit.alone) note = followFade(draft, clip, field, ms);
        break;
      }
      case 'loop':
        only('a sound file', clip.kind === 'media', 'loop');
        if (clip.kind === 'media') clip.loop = valid('loop', () => boolean(value, 'loop'));
        break;
      case 'style':
        only('a failure effect', clip.kind === 'fail', 'style');
        if (clip.kind === 'fail')
          clip.style = valid('style', () => oneOf(value, 'style', FAILURE_STYLES));
        break;
      case 'dim':
        only(
          'a background or a storyboard clip',
          clip.kind === 'background' || clip.kind === 'storyboard',
          fieldName(field),
        );
        if (clip.kind === 'background' || clip.kind === 'storyboard') {
          const limits = BACKGROUND_LIMITS.dim;
          clip.dim = valid(field, () => number(value, fieldName(field), limits.min, limits.max));
        }
        break;
      case 'blur':
        only('a background clip', clip.kind === 'background', fieldName(field));
        if (clip.kind === 'background') {
          const limits = BACKGROUND_LIMITS.blur;
          clip.blur = valid(field, () => number(value, fieldName(field), limits.min, limits.max));
        }
        break;
      case 'frame':
        only('a storyboard clip', clip.kind === 'storyboard', fieldName(field));
        if (clip.kind === 'storyboard') {
          clip.frame = valid(field, () => oneOf(value, fieldName(field), STORYBOARD_FRAMES));
        }
        break;
      default:
        refuse(`A clip has no ${fieldName(field)} to set`);
    }
  }
  return { label: `${label}${note}`, select: [edit.clip] };
}
