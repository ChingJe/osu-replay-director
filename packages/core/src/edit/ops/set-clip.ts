/**
 * Setting the fields of a clip that the properties panel offers (`ClipPatch`): its name, what an
 * element that reads the replay shows, the in-point (a slip), its fades, an audio clip's gain and stems, a
 * sound's loop, a failure effect's style, a background clip's dimming and blur.
 */

import { boolean, firstProblem, number, oneOf, text } from '../../field-checks.ts';
import { checkStems } from '../check-clips.ts';
import { clipDuration, fitFades, REPLAY_ELEMENT_TYPES, TIME_EPSILON } from '../clips.ts';
import { BACKGROUND_LIMITS, NAME_LIMITS, VOLUME_LIMITS } from '../limits.ts';
import { fadeLinkOf } from '../links.ts';
import { FAILURE_STYLES } from '../play-facts.ts';
import { playfieldTimeAt } from '../replay.ts';
import { levelPartnersOf, placeOf, placesOf, quoted, refuse, touch, trackLabel } from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';
import { fieldName, fieldNames } from './field-names.ts';
import { inPointOf, slipClip, slipRange, sourceRate } from './geometry.ts';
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
 * Slips a clip's content to the in-point `to`: the clip stays; the content of the linked clips
 * that cover the same time and have some moves the same video time, so they keep showing the same
 * moment; `alone` leaves them. Every clip that moves keeps to its own file (see `slipRange`: its
 * own length, rate and loop), so the shared shift is cut to what all of them allow; a linked clip
 * whose in-point is a little different stops at its own boundary together with the rest, and the
 * start of a file is a hard limit.
 */
function slip(draft: Draft, clipId: string, to: number, alone: boolean): string {
  const { clip } = touch(draft, clipId, 'own');
  const current = inPointOf(draft, clip);
  if (current === undefined || !Number.isFinite(to)) {
    refuse(`${quoted(draft, clip)} has no content to slip`);
  }
  const rate = draft.tl.clockRate;
  const partners = alone
    ? []
    : levelPartnersOf(draft, clipId).filter(
        (id) => inPointOf(draft, placeOf(draft, id).clip) !== undefined,
      );
  // The shift in video ms, within what each of the clips that move allows.
  let video = (to - current) / sourceRate(clip, rate);
  let lowest = Number.NEGATIVE_INFINITY;
  let highest = Number.POSITIVE_INFINITY;
  for (const member of [clip, ...partners.map((id) => placeOf(draft, id).clip)]) {
    const range = slipRange(draft, member);
    const at = inPointOf(draft, member);
    if (range === null || at === undefined) continue;
    const per = sourceRate(member, rate);
    lowest = Math.max(lowest, (range.min - at) / per);
    highest = Math.min(highest, (range.max - at) / per);
  }
  video = Math.max(lowest, Math.min(highest, video));
  for (const id of partners) {
    const other = touch(draft, id, 'partner').clip;
    slipClip(draft, other, video * sourceRate(other, rate), 'partner');
  }
  slipClip(draft, clip, video * sourceRate(clip, rate), 'own');
  return `Slip ${quoted(draft, clip)}`;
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
        `${quoted(draft, partner)} is linked to this clip, but ${trackLabel(draft.tl, place.track)} is locked, so its fade cannot follow. Unlock it, unlink the fades, or hold Alt to change only this clip.`,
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
  const before = quoted(draft, clip);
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
        const type = draft.layout.elements.find(
          (entry) => entry.id === (clip as { elementId?: string }).elementId,
        )?.type;
        only(
          'an element that reads the replay',
          clip.kind === 'element' && type !== undefined && REPLAY_ELEMENT_TYPES.includes(type),
          'source',
        );
        if (clip.kind !== 'element') break;
        const source = valid('source', () => oneOf(value, 'source', ['replay', 'result']));
        if (source === 'result') {
          clip.replay = null;
        } else {
          // From the replay at the playfield's moment; a clip longer than the replay cannot read it.
          const extent = draft.tl.playExtent;
          const rate = draft.tl.clockRate;
          const reach = clipDuration(clip, rate) * rate;
          if (reach > extent.end - extent.start + TIME_EPSILON) {
            refuse(`${before} is longer than the replay`);
          }
          const wanted = playfieldTimeAt(draft.tl, clip.start) ?? extent.start;
          clip.replay = { inPoint: Math.min(Math.max(wanted, extent.start), extent.end - reach) };
        }
        label = `Show the ${source} in ${before}`;
        break;
      }
      case 'inPoint':
        label = slip(
          draft,
          edit.clip,
          valid('inPoint', () =>
            number(value, fieldName('inPoint'), -Number.MAX_VALUE, Number.MAX_VALUE),
          ),
          edit.alone,
        );
        break;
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
      case 'stems':
        only('game audio', clip.kind === 'gameplayAudio', 'stems');
        if (clip.kind === 'gameplayAudio') {
          valid('stems', () => checkStems(value, 'stems'));
          clip.stems = { ...(value as typeof clip.stems) };
        }
        break;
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
      case 'blur':
        only('a background clip', clip.kind === 'background', fieldName(field));
        if (clip.kind === 'background') {
          const limits = BACKGROUND_LIMITS[field];
          clip[field] = valid(field, () => number(value, fieldName(field), limits.min, limits.max));
        }
        break;
      default:
        refuse(`A clip has no ${fieldName(field)} to set`);
    }
  }
  return { label: `${label}${note}`, select: [edit.clip] };
}
