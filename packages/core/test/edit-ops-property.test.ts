// Random sequences of edits, from two starting time lines: whatever is accepted is a valid time
// line; whatever is refused leaves the input as it was; edits without Alt keep every link's offset;
// a single clip's ripple moves only its own track and the partners of what it moved; joins exist
// exactly where gameplay clips touch; the tracks of a group stay together; clips on locked tracks
// never change; a split keeps the time a track covers; a move keeps lengths; a trim changes only
// the edge it names (and what it pushes); clips an edit does not name, pair with or push stay put;
// no edit throws.
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { clipEnd, TIME_EPSILON } from '../src/edit/clips.ts';
import { isLocked } from '../src/edit/ops/draft.ts';
import type { AnyClip } from '../src/edit/ops/draft.ts';
import type { EditTimeline, Transition } from '../src/edit/edit-timeline.ts';
import { unitEdgeMembers, unitsOf } from '../src/edit/groups.ts';
import { joinKind } from '../src/edit/join-kind.ts';
import { linkOffset } from '../src/edit/links.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { audioTrack, FACTS, song, videoGroup } from './edit-fixtures.ts';
import { CTX, LAYOUT, problemOf, scenario } from './edit-ops-fixtures.ts';

/** A small seeded generator (mulberry32). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;
const pick = <T>(r: Rng, items: readonly T[]): T => items[Math.floor(r() * items.length)]!;
const whole = (r: Rng, max: number): number => Math.floor(r() * max);
const frames = (r: Rng, max: number): number => (whole(r, 2 * max + 1) - max) * 20;

function clipsOf(
  timeline: EditTimeline,
): { clip: AnyClip; track: string; kind: 'video' | 'audio' }[] {
  return [...timeline.video, ...timeline.audio].flatMap((track) =>
    track.clips.map((clip) => ({ clip: clip as AnyClip, track: track.id, kind: track.kind })),
  );
}

const TRANSITIONS: Transition[] = [
  { kind: 'cut' },
  { kind: 'fade', durationMs: 500, align: 'center', fadeGameplaySound: false },
  { kind: 'crossfade', durationMs: 600, align: 'center', fadeGameplaySound: false },
  { kind: 'fastForward', speed: 8 },
  { kind: 'timeJump', durationMs: 1000 },
];

/** An edit that has a fair chance of being accepted, from the time line as it is. */
function randomEdit(r: Rng, timeline: EditTimeline): TimelineEdit {
  const clips = clipsOf(timeline);
  const tracks = [...timeline.video, ...timeline.audio];
  if (tracks.length === 0) return { op: 'addTrack', kind: 'video', index: 0, group: null };
  const alone = r() < 0.2;
  const some = () => (clips.length === 0 ? 'none' : pick(r, clips).clip.id);
  // Sometimes a group row's unit: its clips together.
  let list = [some()];
  let unit: { clips: string[] } | null = null;
  if (timeline.groups.length > 0 && r() < 0.35) {
    const units = unitsOf(timeline, pick(r, timeline.groups).id);
    if (units.length > 0) {
      unit = pick(r, units);
      list = unit.clips;
    }
  }
  const timeAt = () => whole(r, 4000) * 20;
  switch (whole(r, 30)) {
    case 0:
    case 1:
    case 2:
      return {
        op: 'move',
        clips: list,
        delta: frames(r, 40),
        ...(unit === null && r() < 0.2 ? { toTrack: pick(r, tracks).id } : {}),
        alone: unit === null && alone,
      };
    case 3:
      return {
        op: 'nudge',
        clips: list,
        frames: r() < 0.5 ? -1 : 1,
        alone: unit === null && alone,
      };
    case 4:
    case 5: {
      const edge = r() < 0.5 ? 'start' : 'end';
      const first = clips.find((entry) => entry.clip.id === list[0]);
      const at =
        first === undefined
          ? 0
          : edge === 'start'
            ? first.clip.start
            : clipEnd(first.clip, timeline.clockRate);
      const members = unit === null ? list : unitEdgeMembers(timeline, unit, edge, CTX.frameMs);
      return {
        op: 'trim',
        clips: members,
        edge,
        to: Math.max(0, at + frames(r, 60)),
        push: unit === null,
        alone: unit === null && alone,
      };
    }
    case 6:
    case 7: {
      const first = clips.find((entry) => entry.clip.id === list[0]);
      const at =
        first === undefined
          ? 0
          : first.clip.start +
            Math.round((r() * (clipEnd(first.clip, timeline.clockRate) - first.clip.start)) / 20) *
              20;
      return { op: 'split', clips: list, at, alone: unit === null && alone };
    }
    case 8:
      return { op: 'delete', clips: list, alone: unit === null && alone };
    case 9:
      return { op: 'rippleDelete', clips: list, alone: unit === null && alone };
    case 10:
      return { op: 'closeGap', track: pick(r, tracks).id, at: timeAt() };
    case 11:
      return { op: 'setEnabled', clips: list, enabled: r() < 0.5, alone: unit === null && alone };
    case 12: {
      const video = clips.filter((entry) => entry.kind === 'video');
      const audio = clips.filter((entry) => entry.kind === 'audio');
      return video.length === 0 || audio.length === 0
        ? { op: 'unlink', clip: some() }
        : { op: 'link', video: pick(r, video).clip.id, audio: pick(r, audio).clip.id };
    }
    case 13:
      return { op: 'unlink', clip: some() };
    case 14:
      return { op: 'moveIntoSync', clips: list };
    case 15:
      return { op: 'setTransition', clip: some(), transition: pick(r, TRANSITIONS) };
    case 16:
      return {
        op: 'addTrack',
        kind: pick(r, ['video', 'audio'] as const),
        index: whole(r, 6),
        group: null,
      };
    case 17:
      return r() < 0.3
        ? { op: 'removeTrack', track: pick(r, tracks).id }
        : { op: 'setTrack', track: pick(r, tracks).id, patch: { name: 'T', locked: r() < 0.2 } };
    case 18:
    case 19:
      return {
        op: 'moveTracks',
        tracks: [pick(r, tracks).id],
        index: whole(r, 6),
        group: timeline.groups.length > 0 && r() < 0.5 ? pick(r, timeline.groups).id : null,
      };
    case 20:
    case 21:
      return {
        op: 'group',
        tracks: [pick(r, tracks).id, pick(r, tracks).id, pick(r, tracks).id],
        name: 'G',
      };
    case 22:
      return timeline.groups.length === 0
        ? { op: 'setTrack', track: pick(r, tracks).id, patch: { name: 'T' } }
        : r() < 0.5
          ? { op: 'ungroup', group: pick(r, timeline.groups).id }
          : r() < 0.2
            ? { op: 'removeGroup', group: pick(r, timeline.groups).id }
            : {
                op: 'setGroup',
                group: pick(r, timeline.groups).id,
                patch: { collapsed: r() < 0.5, priority: r() < 0.5 ? 3 : null },
              };
    case 23:
      return timeline.groups.length === 0
        ? { op: 'setTrack', track: pick(r, tracks).id, patch: { name: 'T' } }
        : (() => {
            const group = pick(r, timeline.groups);
            return group.kind === 'video'
              ? {
                  op: 'setGroupProperty',
                  group: group.id,
                  property: pick(r, ['opacity', 'position', 'scale'] as const),
                  at: r() < 0.5 ? null : timeAt(),
                  value: 0.5,
                }
              : {
                  op: 'groupKeyframe',
                  group: group.id,
                  property: 'volumeDb',
                  action: { kind: 'add', at: timeAt() },
                };
          })();
    case 24:
      return {
        op: 'addClip',
        track: pick(r, tracks).id,
        clip: {
          kind: 'element',
          start: timeAt(),
          disabled: false,
          name: null,
          fadeInMs: 0,
          fadeOutMs: 0,
          elementId: pick(r, ['custom-text', 'custom-video']),
          duration: 1000 + whole(r, 40) * 20,
          follows: null,
          media: { inPoint: 0 },
          transform: {
            rect: null,
            position: { value: [0, 0], keys: [] },
            scale: { value: 1, keys: [] },
            rotation: { value: 0, keys: [] },
            opacity: { value: 1, keys: [] },
            crop: { value: [0, 0, 0, 0], keys: [] },
          },
        },
      };
    case 25:
      return r() < 0.5
        ? { op: 'setClip', clip: some(), patch: { inPoint: whole(r, 400) * 20 }, alone }
        : { op: 'setClip', clip: some(), patch: { name: 'Clip', gainDb: -3 }, alone };
    case 26:
      return {
        op: 'setProperty',
        clip: some(),
        property: 'opacity',
        at: r() < 0.5 ? null : timeAt(),
        value: r(),
      };
    case 27:
      return {
        op: 'keyframe',
        clip: some(),
        property: pick(r, ['opacity', 'position', 'scale'] as const),
        action: { kind: 'add', at: whole(r, 100) * 20 },
      };
    case 28:
      return {
        op: 'volumePoint',
        clip: some(),
        action: { kind: 'add', at: whole(r, 400) * 20, db: -3 },
      };
    default:
      return {
        op: 'monitorDrag',
        clips: list,
        at: timeAt(),
        drag:
          r() < 0.5
            ? { kind: 'move', delta: [10, 10] }
            : { kind: 'scale', factor: 1.1, anchor: [960, 540] },
      };
  }
}

/** Start of every clip by id. */
function starts(timeline: EditTimeline): Map<string, number> {
  return new Map(clipsOf(timeline).map((entry) => [entry.clip.id, entry.clip.start]));
}

/** Every link's offset by id. */
function offsets(timeline: EditTimeline): Map<string, number> {
  return new Map(timeline.links.map((link) => [link.id, linkOffset(timeline, link.id)]));
}

/** Checks what holds after every accepted edit, whatever the edit. */
function checkInvariants(timeline: EditTimeline): void {
  expect(problemOf(timeline)).toBeNull();
  for (const track of timeline.video) {
    track.clips.forEach((clip, index) => {
      if (clip.kind !== 'gameplay' && clip.kind !== 'scene') return;
      const before = index > 0 ? track.clips[index - 1]! : null;
      const touching =
        before !== null &&
        Math.abs(clipEnd(before, timeline.clockRate) - clip.start) <= TIME_EPSILON &&
        joinKind(before, clip) !== null;
      expect(clip.transitionIn !== null).toBe(touching);
    });
  }
  const linked = new Set<string>();
  for (const link of timeline.links) {
    expect(linked.has(link.video) || linked.has(link.audio)).toBe(false);
    linked.add(link.video);
    linked.add(link.audio);
  }
  for (const kind of ['video', 'audio'] as const) {
    const tracks = timeline[kind];
    for (const group of timeline.groups.filter((candidate) => candidate.kind === kind)) {
      const at = tracks.flatMap((track, index) => (track.group === group.id ? [index] : []));
      expect(at.length).toBeGreaterThan(0);
      expect(at[at.length - 1]! - at[0]! + 1).toBe(at.length);
    }
  }
}

/** Ops that must not change any link's offset when they are not `alone`. */
const KEEPS_OFFSETS = new Set([
  'move',
  'nudge',
  'trim',
  'split',
  'delete',
  'rippleDelete',
  'closeGap',
  'setEnabled',
]);

function run(
  seed: number,
  start: () => EditTimeline,
  steps: number,
  accepted: Map<string, number>,
): void {
  const r = random(seed);
  let timeline = start();
  checkInvariants(timeline);
  for (let step = 0; step < steps; step++) {
    const edit = randomEdit(r, timeline);
    const before = JSON.stringify(timeline);
    const result = applyEdit(timeline, LAYOUT, edit, CTX);
    expect(JSON.stringify(timeline)).toBe(before);
    if (!result.ok) {
      expect(result.reason.length).toBeGreaterThan(0);
      continue;
    }
    accepted.set(edit.op, (accepted.get(edit.op) ?? 0) + 1);
    checkInvariants(result.timeline);
    const alone = 'alone' in edit && edit.alone;
    // A trim that pushes grows a clip at its front: against a partner it does not drag along
    // (one that did not cover the same span), that is one of the ways to get out of sync.
    const pushes = result.label.includes('pushes');
    if (KEEPS_OFFSETS.has(edit.op) && !alone) {
      const left = pushes && edit.op === 'trim' ? notTogether(timeline, edit.clips) : new Set();
      const was = offsets(timeline);
      const now = offsets(result.timeline);
      for (const [id, offset] of now) {
        if (was.has(id) && !left.has(id))
          expect(offset, `${id} after ${JSON.stringify(edit)}`).toBeCloseTo(was.get(id)!, 6);
      }
    }
    checkEdit(edit, timeline, result.timeline, pushes);
    if (
      (edit.op === 'rippleDelete' && edit.clips.length === 1 && !alone) ||
      edit.op === 'closeGap'
    ) {
      checkRippleReach(timeline, result.timeline, edit);
    }
    timeline = result.timeline;
  }
}

/** The ids of the links of `clips` whose pair did not cover the same span in sync (a trim leaves such a partner out). */
function notTogether(timeline: EditTimeline, clips: readonly string[]): Set<string> {
  const entries = new Map(clipsOf(timeline).map((entry) => [entry.clip.id, entry.clip]));
  const rate = timeline.clockRate;
  const left = new Set<string>();
  for (const link of timeline.links) {
    if (!clips.includes(link.video) && !clips.includes(link.audio)) continue;
    const video = entries.get(link.video)!;
    const audio = entries.get(link.audio)!;
    const together =
      Math.abs(linkOffset(timeline, link.id)) < CTX.frameMs / 2 &&
      Math.abs(video.start - audio.start) <= TIME_EPSILON &&
      Math.abs(clipEnd(video, rate) - clipEnd(audio, rate)) <= TIME_EPSILON;
    if (!together) left.add(link.id);
  }
  return left;
}

const lengthOf = (clip: AnyClip, rate: number): number => clipEnd(clip, rate) - clip.start;

/** The clips an edit lists, those linked to them, and (a push) everything on the pushed track. */
function reach(
  edit: TimelineEdit,
  before: EditTimeline,
  entries: ReturnType<typeof clipsOf>,
  pushes: boolean,
): Set<string> {
  const listed = 'clips' in edit ? edit.clips : [];
  const alone = 'alone' in edit && edit.alone;
  const allowed = new Set(listed);
  // A push moves the later clips of the track and their partners, `alone` or not.
  const pushed = new Set<string>();
  if (pushes) {
    const track = entries.find((entry) => entry.clip.id === listed[0])?.track;
    for (const entry of entries) if (entry.track === track) pushed.add(entry.clip.id);
  }
  const leading = alone ? pushed : new Set([...allowed, ...pushed]);
  for (const id of pushed) allowed.add(id);
  for (const link of before.links) {
    if (leading.has(link.video)) allowed.add(link.audio);
    if (leading.has(link.audio)) allowed.add(link.video);
  }
  return allowed;
}

/** What an accepted edit keeps whatever the clips: locked tracks, covered time, lengths, edges, places. */
function checkEdit(
  edit: TimelineEdit,
  before: EditTimeline,
  after: EditTimeline,
  pushes: boolean,
): void {
  const rate = before.clockRate;
  const where = JSON.stringify(edit);
  // Clips on a track that was locked and is still locked do not change at all.
  const tracksAfter = new Map([...after.video, ...after.audio].map((track) => [track.id, track]));
  for (const track of [...before.video, ...before.audio]) {
    const next = tracksAfter.get(track.id);
    if (next === undefined || !isLocked(before, track) || !isLocked(after, next)) continue;
    expect(JSON.stringify(next.clips), `locked ${track.id} after ${where}`).toBe(
      JSON.stringify(track.clips),
    );
  }
  const was = new Map(clipsOf(before).map((entry) => [entry.clip.id, entry.clip]));
  const now = new Map(clipsOf(after).map((entry) => [entry.clip.id, entry.clip]));
  if (edit.op === 'split') {
    const covered = (timeline: EditTimeline): Map<string, number> =>
      new Map(
        [...timeline.video, ...timeline.audio].map((track) => [
          track.id,
          track.clips.reduce((sum, clip) => sum + lengthOf(clip, rate), 0),
        ]),
      );
    const had = covered(before);
    for (const [id, time] of covered(after)) {
      expect(time, `${id} covers the same time after ${where}`).toBeCloseTo(had.get(id)!, 6);
    }
  }
  if (['move', 'nudge', 'rippleDelete', 'closeGap', 'setEnabled', 'delete'].includes(edit.op)) {
    for (const [id, clip] of now) {
      if (was.has(id)) {
        expect(lengthOf(clip, rate), `${id} keeps its length after ${where}`).toBeCloseTo(
          lengthOf(was.get(id)!, rate),
          6,
        );
      }
    }
  }
  if (edit.op === 'trim') {
    const to = Math.round(edit.to / CTX.frameMs) * CTX.frameMs;
    for (const id of edit.clips) {
      const [first, then] = [was.get(id)!, now.get(id)!];
      const [end, endNow] = [clipEnd(first, rate), clipEnd(then, rate)];
      if (pushes) {
        // The clip stays where it starts and grows at the far end.
        expect(then.start, `${id} start after ${where}`).toBeCloseTo(first.start, 6);
      } else if (edit.edge === 'start') {
        expect(endNow, `${id} end after ${where}`).toBeCloseTo(end, 6);
        expect(then.start, `${id} start after ${where}`).toBeCloseTo(to, 6);
      } else {
        expect(then.start, `${id} start after ${where}`).toBeCloseTo(first.start, 6);
        expect(endNow, `${id} end after ${where}`).toBeCloseTo(to, 6);
      }
    }
  }
  if (
    'clips' in edit &&
    ['move', 'nudge', 'trim', 'split', 'delete', 'setEnabled'].includes(edit.op)
  ) {
    const named = reach(edit, before, clipsOf(before), pushes);
    for (const [id, clip] of was) {
      if (named.has(id) || !now.has(id)) continue;
      expect(now.get(id)!.start, `${id} stays after ${where}`).toBeCloseTo(clip.start, 6);
      if (edit.op === 'trim') {
        expect(clipEnd(now.get(id)!, rate), `${id} keeps its end after ${where}`).toBeCloseTo(
          clipEnd(clip, rate),
          6,
        );
      }
    }
  }
}

/** A ripple changes the clips of its own track and the partners of those, nothing else. */
function checkRippleReach(before: EditTimeline, after: EditTimeline, edit: TimelineEdit): void {
  const entries = clipsOf(before);
  const trackId =
    edit.op === 'closeGap'
      ? edit.track
      : entries.find((entry) => entry.clip.id === (edit as { clips: string[] }).clips[0])!.track;
  const allowed = new Set(
    entries.filter((entry) => entry.track === trackId).map((entry) => entry.clip.id),
  );
  for (const link of before.links) {
    if (allowed.has(link.video)) allowed.add(link.audio);
    if (allowed.has(link.audio)) allowed.add(link.video);
  }
  const was = starts(before);
  const now = starts(after);
  for (const [id, at] of was) {
    const changed = !now.has(id) || Math.abs(now.get(id)! - at) > TIME_EPSILON;
    if (changed && !allowed.has(id)) {
      throw new Error(`a ripple moved ${id}, off track ${trackId}: ${JSON.stringify(edit)}`);
    }
  }
}

/** The scenario with a group (V2, V3), a locked track (the video's sound) and a card linked to a song. */
function crowded(): EditTimeline {
  const base = scenario();
  base.groups = [videoGroup('cam-group', { name: 'Cam' })];
  base.video[1]!.group = 'cam-group';
  base.video[2]!.group = 'cam-group';
  base.audio[1]!.locked = true;
  // A locked picture track whose clips follow the main one: deleting that track must refuse.
  base.video[1]!.locked = true;
  for (const clip of base.video[1]!.clips) (clip as { follows: string | null }).follows = 'main';
  base.audio.push(audioTrack('music', [song('s1', 40_000, 0, 5000)]));
  base.links.unshift({ id: 'link-card', video: 'card', audio: 's1', sync: 0, fadesLinked: true });
  return base;
}

const REAL = () =>
  buildEditTimeline({ rules: DEFAULT_TIMELINE_RULES, layout: LAYOUT, tracks: null, facts: FACTS });

/** How many random sequences to run (ORD_PROPERTY_SEEDS for a longer search). */
const SEEDS = Number(process.env.ORD_PROPERTY_SEEDS ?? 40);

describe('random sequences of edits', () => {
  const accepted = new Map<string, number>();

  it(`keep the time line valid, refuse without changing it, and keep the links in sync (${SEEDS} sequences)`, () => {
    for (let seed = 1; seed <= SEEDS; seed++) run(seed, scenario, 60, accepted);
  });

  it('do the same from a time line with a group, a locked track and a card linked to a song', () => {
    for (let seed = 2001; seed <= 2000 + SEEDS; seed++) run(seed, crowded, 60, accepted);
  });

  it('do the same from a time line built for a play', () => {
    for (let seed = 1001; seed <= 1000 + SEEDS; seed++) run(seed, REAL, 60, accepted);
  });

  it('accepted every kind of edit at least once', () => {
    for (const op of [
      'move',
      'trim',
      'split',
      'delete',
      'rippleDelete',
      'closeGap',
      'setEnabled',
      'link',
      'unlink',
      'moveTracks',
      'group',
      'addTrack',
      'setTrack',
      'setClip',
      'setProperty',
      'keyframe',
      'addClip',
      'nudge',
      'moveIntoSync',
      'setTransition',
      'removeTrack',
      'ungroup',
      'removeGroup',
      'setGroup',
      'setGroupProperty',
      'groupKeyframe',
      'volumePoint',
      'monitorDrag',
    ]) {
      expect(accepted.get(op) ?? 0, op).toBeGreaterThan(0);
    }
  });
});
