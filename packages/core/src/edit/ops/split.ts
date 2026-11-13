/**
 * Splitting clips at a time. Each clip that the cut crosses becomes two (the left keeps the id and
 * the link); a partner that the cut crosses is split with it and the halves are linked in pairs;
 * a partner it does not cross stays with the half it overlaps more (the left, when equal).
 */

import { copyData } from '../../field-checks.ts';
import { fitFades, TIME_EPSILON } from '../clips.ts';
import type { AudioClip, ClipTransform, Link } from '../edit-timeline.ts';
import { shapeOf, splitAnimated } from './animated.ts';
import {
  allIds,
  endOf,
  listed,
  moved,
  newId,
  partnerOf,
  placeOf,
  quoted,
  refuse,
  snap,
  sortLinks,
  touch,
} from './draft.ts';
import type { AnyClip, Draft } from './draft.ts';
import { lengthLimits, refuseClip, seconds, sourceRate } from './geometry.ts';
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
function problemAt(draft: Draft, clip: Readonly<AnyClip>, at: number): string | null {
  if (clip.kind === 'fail' || (clip.kind === 'gameplayAudio' && clip.part === 'fail')) {
    return 'cannot be split: a failure effect is one piece';
  }
  const rate = draft.tl.clockRate;
  const min = lengthLimits(clip, rate).min;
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
    case 'scene': {
      const card = right as typeof clip;
      clip.duration = rel;
      card.duration = length - rel;
      card.inPoint = clip.inPoint + rel;
      splitTransform(clip.transform, card.transform, rel);
      break;
    }
    case 'element': {
      const shown = right as typeof clip;
      clip.duration = rel;
      shown.duration = length - rel;
      shown.media = { inPoint: clip.media.inPoint + rel };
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

export function splitClips(
  draft: Draft,
  edit: { clips: string[]; at: number; alone: boolean },
): Outcome {
  const at = snap(draft, edit.at);
  const own = listed(draft, edit.clips);
  const crossed = (id: string): boolean => {
    const { clip } = placeOf(draft, id);
    return clip.start < at - TIME_EPSILON && endOf(draft, clip) > at + TIME_EPSILON;
  };
  const targets = own.filter(crossed);
  if (targets.length === 0) refuse('Select a clip that the cut crosses to split it');
  for (const id of targets) {
    const { clip } = placeOf(draft, id);
    const problem = problemAt(draft, clip, at);
    if (problem !== null) refuseClip(draft, clip, 'own', problem);
  }
  // The partners the cut crosses (with both halves long enough) are cut as well.
  const partnerCuts: string[] = [];
  if (!edit.alone) {
    for (const id of targets) {
      const partner = partnerOf(draft, id);
      if (partner === null || targets.includes(partner.clip) || partnerCuts.includes(partner.clip))
        continue;
      const { clip } = placeOf(draft, partner.clip);
      if (crossed(partner.clip) && problemAt(draft, clip, at) === null)
        partnerCuts.push(partner.clip);
    }
  }
  const taken = allIds(draft);
  const cuts = [...targets, ...partnerCuts];
  for (const id of cuts) touch(draft, id, partnerCuts.includes(id) ? 'partner' : 'own');
  // Partners of cut clips that stay whole are linked to a half; touching them is not needed (they do not change).
  const first = quoted(draft, placeOf(draft, targets[0]!).clip);
  const rights = new Map<string, string>();
  const originals = new Map(cuts.map((id) => [id, placeOf(draft, id).clip.start]));
  const lengths = new Map(cuts.map((id) => [id, endOf(draft, placeOf(draft, id).clip)]));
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
  assignLinks(draft, cuts, rights, originals, lengths, at, taken);
  return {
    label: `Split ${targets.length > 1 ? `${targets.length} clips` : first} at ${seconds(at)}`,
    select: targets.map((id) => rights.get(id)!),
  };
}

/** Gives each right half its link: new for a cut pair; else the link goes to the half that overlaps the partner more. */
function assignLinks(
  draft: Draft,
  cuts: readonly string[],
  rights: ReadonlyMap<string, string>,
  originals: ReadonlyMap<string, number>,
  ends: ReadonlyMap<string, number>,
  at: number,
  taken: Set<string>,
): void {
  const links = draft.tl.links;
  const added: Link[] = [];
  for (const id of cuts) {
    const link = links.find((candidate) => candidate.video === id || candidate.audio === id);
    if (link === undefined) continue;
    const other = link.video === id ? link.audio : link.video;
    const rightId = rights.get(id)!;
    if (rights.has(other)) {
      if (link.video === id) {
        added.push({
          id: newId(draft, `link-${rightId}`, taken),
          video: rightId,
          audio: rights.get(other)!,
          sync: link.sync,
          fadesLinked: link.fadesLinked,
        });
      }
      continue;
    }
    // The partner stays whole: the half with more of its time keeps the link (the left one on a tie).
    const partner = placeOf(draft, other).clip;
    const from = originals.get(id)!;
    const to = ends.get(id)!;
    const over = (a: number, b: number): number =>
      Math.max(0, Math.min(b, endOf(draft, partner)) - Math.max(a, partner.start));
    if (over(at, to) > over(from, at) + TIME_EPSILON) {
      if (link.video === id) link.video = rightId;
      else link.audio = rightId;
    }
  }
  links.push(...added);
  sortLinks(draft);
}
