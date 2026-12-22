/**
 * Splitting clips at a time. Each clip that the cut crosses becomes two (the left keeps the id and
 * the link); the clips linked to it that the cut crosses are split with it, and the left halves
 * stay linked as the right halves are in a link of their own; a linked clip the cut does not cross
 * stays with the half it overlaps more (the left, when equal). `splitAll` cuts every unlocked track.
 */

import { copyData } from '../../field-checks.ts';
import { fitFades, TIME_EPSILON } from '../clips.ts';
import { failSpans, storyboardTime } from '../fail-clock.ts';
import type { AudioClip, ClipTransform, Link } from '../edit-timeline.ts';
import { shapeOf, splitAnimated } from './animated.ts';
import {
  allIds,
  endOf,
  listed,
  moved,
  newId,
  partnersOf,
  placeOf,
  quoted,
  refuse,
  snap,
  sortLinks,
  touch,
} from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';
import { refuseClip, seconds, sourceRate } from './geometry.ts';
import { lengthLimits } from '../length-limits.ts';
import type { Outcome } from './outcome.ts';
import { splitTransitions } from '../settle-transitions.ts';

const TRANSFORM_PROPERTIES = ['position', 'scale', 'rotation', 'opacity', 'crop'] as const;

/** Cuts a clip's keyframes at `rel` ms from its start: the left keeps the earlier, the right the rest, counted from the cut. */
function splitTransform(left: ClipTransform, right: ClipTransform, rel: number): void {
  for (const property of TRANSFORM_PROPERTIES) {
    splitAnimated(left[property], right[property], shapeOf(property), rel, TIME_EPSILON);
  }
}

/** Why `clip` cannot be cut at `at` (a half too short, a clip that has no halves), or null when it can. */
export function problemAt(draft: Draft, clip: Readonly<AnyClip>, at: number): string | null {
  if (clip.kind === 'fail' || (clip.kind === 'gameplayAudio' && clip.part === 'fail')) {
    return 'cannot be split: a failure effect is one piece';
  }
  const rate = draft.tl.clockRate;
  const min = lengthLimits(clip, rate).minVideoMs;
  if (at - clip.start < min - TIME_EPSILON || endOf(draft, clip) - at < min - TIME_EPSILON) {
    return `would leave a part shorter than ${seconds(min)}`;
  }
  return null;
}

/** The volume line of an audio clip at source time `at`: dB, linear between points, level outside. */
function volumeAt(points: readonly { at: number; db: number }[], at: number): number {
  if (at <= points[0]!.at) return points[0]!.db;
  const last = points[points.length - 1]!;
  if (at >= last.at) return last.db;
  let index = 1;
  while (points[index]!.at < at) index++;
  const from = points[index - 1]!;
  const to = points[index]!;
  return from.db + ((to.db - from.db) * (at - from.at)) / (to.at - from.at);
}

/** Cuts the volume line at source time `at`, each half getting a point there so the line is unchanged. */
function splitVolume(left: AudioClip, right: AudioClip, at: number): void {
  const points = left.volume;
  if (points.length === 0) return;
  const db = volumeAt(points, at);
  const used = new Set(points.map((point) => point.id));
  const fresh = (): string => {
    let n = points.length + 1;
    while (used.has(`p${n}`)) n++;
    used.add(`p${n}`);
    return `p${n}`;
  };
  const onPoint = points.some((point) => Math.abs(point.at - at) <= TIME_EPSILON);
  const before = points.filter((point) => point.at < at - TIME_EPSILON);
  const after = points.filter((point) => point.at > at + TIME_EPSILON);
  left.volume = [
    ...before,
    ...(onPoint
      ? points.filter((p) => Math.abs(p.at - at) <= TIME_EPSILON)
      : [{ id: fresh(), at, db }]),
  ];
  right.volume = [{ id: fresh(), at, db }, ...after.map((point) => ({ ...point }))];
}

/** Splits `clip` (in `draft`) at `at`: `clip` becomes the left half; the right half is added after it and returned. */
function splitClip(draft: Draft, clip: AnyClip, at: number, taken: Set<string>): AnyClip {
  const rate = draft.tl.clockRate;
  const rel = at - clip.start;
  const length = endOf(draft, clip) - clip.start;
  const right = copyData(clip);
  right.id = newId(draft, clip.id, taken);
  right.start = at;
  switch (clip.kind) {
    case 'playfield': {
      const cut = clip.inPoint + rel * rate;
      const picture = right as typeof clip;
      clip.outPoint = cut;
      picture.inPoint = cut;
      splitTransform(clip.transform, picture.transform, rel);
      break;
    }
    case 'background': {
      const part = right as typeof clip;
      clip.duration = rel;
      part.duration = length - rel;
      splitTransform(clip.transform, part.transform, rel);
      break;
    }
    case 'storyboard': {
      const part = right as typeof clip;
      clip.duration = rel;
      part.duration = length - rel;
      part.inPoint = storyboardTime(clip, at, rate, failSpans(draft.tl));
      splitTransform(clip.transform, part.transform, rel);
      break;
    }
    case 'storyboardAudio': {
      const sound = right as typeof clip;
      const cut = storyboardTime(clip, at, rate, failSpans(draft.tl));
      clip.duration = rel;
      sound.duration = length - rel;
      sound.inPoint = cut;
      splitVolume(clip, sound, cut);
      break;
    }
    case 'scene': {
      const card = right as typeof clip;
      clip.duration = rel;
      card.duration = length - rel;
      card.inPoint = clip.inPoint + rel;
      if (clip.replay !== undefined) {
        card.replay = { inPoint: clip.replay.inPoint + rel * rate };
      }
      splitTransform(clip.transform, card.transform, rel);
      break;
    }
    case 'element': {
      const shown = right as typeof clip;
      clip.duration = rel;
      shown.duration = length - rel;
      shown.media = {
        inPoint: clip.media.inPoint + rel * clip.media.speed,
        speed: clip.media.speed,
      };
      if (clip.replay !== null) shown.replay = { inPoint: clip.replay.inPoint + rel * rate };
      splitTransform(clip.transform, shown.transform, rel);
      break;
    }
    case 'gameplayAudio': {
      const sound = right as typeof clip;
      if (clip.part === 'play' && sound.part === 'play') {
        const cut = clip.inPoint + rel * rate;
        clip.outPoint = cut;
        sound.inPoint = cut;
        splitVolume(clip, sound, cut);
      }
      break;
    }
    case 'song':
    case 'media': {
      const sound = right as typeof clip;
      const cut = clip.inPoint + rel * sourceRate(clip, rate);
      clip.duration = rel;
      sound.duration = length - rel;
      sound.inPoint = cut;
      splitVolume(clip, sound, cut);
      break;
    }
    case 'fail':
      break;
  }
  // The cut is not an edge of the clip: the left half does not fade out there, nor the right one in.
  // Splitting inside a fade therefore changes the picture there (each half starts or ends at full
  // opacity); a fade belongs to a clip's edge and there is no way to start a clip part-way
  // through one, so this is accepted.
  clip.fadeOutMs = 0;
  right.fadeInMs = 0;
  fitFades(clip, rel);
  fitFades(right, length - rel);
  return right;
}

/** Whether a cut at `at` is inside `clip`. */
export function crossedBy(draft: Draft, id: string, at: number): boolean {
  const { clip } = placeOf(draft, id);
  return clip.start < at - TIME_EPSILON && endOf(draft, clip) > at + TIME_EPSILON;
}

/**
 * Cuts the clips `own` (the clips the edit is about) and `partners` (cut because they are linked
 * to one of them) at `at`; the left halves keep the ids. Returns each right half's id by the
 * clip's. Every link a cut clip is in is split in two: the left halves stay in it, the right
 * halves are in a new one, and a linked clip the cut leaves whole goes with the half that has more
 * of its time.
 */
export function cutAt(
  draft: Draft,
  own: readonly string[],
  partners: readonly string[],
  at: number,
): Map<string, string> {
  const taken = allIds(draft);
  const cuts = [...own, ...partners];
  for (const id of cuts) touch(draft, id, partners.includes(id) ? 'partner' : 'own');
  // Linked clips the cut leaves whole are not touched: they do not change.
  const rights = new Map<string, string>();
  const originals = new Map(cuts.map((id) => [id, placeOf(draft, id).clip.start]));
  const ends = new Map(cuts.map((id) => [id, endOf(draft, placeOf(draft, id).clip)]));
  for (const id of cuts) {
    const { clip, track } = placeOf(draft, id);
    const right = splitClip(draft, clip, at, taken);
    const list: AnyClip[] = track.clips;
    list.splice(list.indexOf(clip) + 1, 0, right);
    rights.set(id, right.id);
    // The transition on the cut clip's end goes with the right half.
    if (track.kind === 'video') splitTransitions(track, id, right.id);
  }
  moved(draft);
  for (const [id, rightId] of rights) {
    draft.touched.add(id);
    draft.touched.add(rightId);
  }
  assignLinks(draft, rights, originals, ends, at, taken);
  return rights;
}

export function splitClips(
  draft: Draft,
  edit: { clips: string[]; at: number; alone: boolean },
): Outcome {
  const at = snap(draft, edit.at);
  const own = listed(draft, edit.clips);
  const targets = own.filter((id) => crossedBy(draft, id, at));
  if (targets.length === 0) refuse('Select a clip that the cut crosses to split it');
  for (const id of targets) {
    const { clip } = placeOf(draft, id);
    const problem = problemAt(draft, clip, at);
    if (problem !== null) refuseClip(draft, clip, 'own', problem);
  }
  // The linked clips the cut crosses (with both halves long enough) are cut as well.
  const partnerCuts: string[] = [];
  if (!edit.alone) {
    for (const id of targets) {
      for (const partner of partnersOf(draft, id)) {
        if (targets.includes(partner) || partnerCuts.includes(partner)) continue;
        const { clip } = placeOf(draft, partner);
        if (crossedBy(draft, partner, at) && problemAt(draft, clip, at) === null) {
          partnerCuts.push(partner);
        }
      }
    }
  }
  const first = quoted(placeOf(draft, targets[0]!).clip);
  const rights = cutAt(draft, targets, partnerCuts, at);
  return {
    label: `Split ${targets.length > 1 ? `${targets.length} clips` : first} at ${seconds(at)}`,
    select: targets.map((id) => rights.get(id)!),
  };
}

/** What is said of a clip that `splitAll` leaves whole. */
function leftWhole(clip: Readonly<AnyClip>, problem: string): string {
  if (clip.kind === 'fail') return 'the failure effect is one piece and was left whole';
  if (clip.kind === 'gameplayAudio' && clip.part === 'fail') {
    return 'the failure sound is one piece and was left whole';
  }
  return `${quoted(clip)} ${problem} and was left whole`;
}

/**
 * Cuts every unlocked track, video and audio, at `at`: each clip the cut crosses becomes two. What
 * cannot be cut (a failure effect, a clip that would leave a part too short) is left whole and
 * said in the label; a locked track is not touched, and its linked clips stay with the half that
 * has more of their time.
 */
export function splitAll(draft: Draft, rawAt: number): Outcome {
  const at = snap(draft, rawAt);
  const cuts: string[] = [];
  const tracks = new Set<string>();
  const notes = new Set<string>();
  for (const track of [...draft.tl.video, ...draft.tl.audio]) {
    if (track.locked) continue;
    for (const clip of track.clips) {
      if (!crossedBy(draft, clip.id, at)) continue;
      const problem = problemAt(draft, clip, at);
      if (problem === null) {
        cuts.push(clip.id);
        tracks.add(track.id);
      } else {
        notes.add(leftWhole(clip, problem));
      }
    }
  }
  if (cuts.length === 0) {
    refuse(
      notes.size > 0
        ? `Nothing can be cut at ${seconds(at)}: ${[...notes].join('; ')}`
        : `No unlocked track has a clip that the cut at ${seconds(at)} crosses`,
    );
  }
  cutAt(draft, cuts, [], at);
  const where = `${tracks.size} track${tracks.size === 1 ? '' : 's'}`;
  return { label: [`Cut ${where} at ${seconds(at)}`, ...notes].join(' · ') };
}

/**
 * Gives each right half its link. The links of cut clips are split: the left halves keep the
 * link, the right halves are linked in a new one, and a clip of the link that was left whole goes
 * to the half that overlaps it more (the left one on a tie). A side left with one clip has no link.
 */
function assignLinks(
  draft: Draft,
  rights: ReadonlyMap<string, string>,
  originals: ReadonlyMap<string, number>,
  ends: ReadonlyMap<string, number>,
  at: number,
  taken: Set<string>,
): void {
  const dissolved = new Set<string>();
  const added: Link[] = [];
  for (const link of draft.tl.links) {
    const cut = link.clips.filter((id) => rights.has(id));
    if (cut.length === 0) continue;
    const from = Math.min(...cut.map((id) => originals.get(id)!));
    const to = Math.max(...cut.map((id) => ends.get(id)!));
    const left = [...cut];
    const right = cut.map((id) => rights.get(id)!);
    for (const id of link.clips.filter((member) => !rights.has(member))) {
      const whole = placeOf(draft, id).clip;
      const over = (a: number, b: number): number =>
        Math.max(0, Math.min(b, endOf(draft, whole)) - Math.max(a, whole.start));
      (over(at, to) > over(from, at) + TIME_EPSILON ? right : left).push(id);
    }
    if (left.length >= 2) link.clips = left.sort();
    else dissolved.add(link.id);
    if (right.length >= 2) {
      added.push({
        id: newId(draft, `link-${right.slice().sort()[0]!}`, taken),
        clips: right.sort(),
        fadesLinked: link.fadesLinked,
      });
    }
  }
  draft.tl.links = [...draft.tl.links.filter((link) => !dissolved.has(link.id)), ...added];
  sortLinks(draft);
}
