// Random sequences of edits, from two starting time lines: whatever is accepted is a valid time
// line; whatever is refused leaves the input as it was; edits without Alt take every linked clip
// along; closing a gap moves only its own track and the clips linked to what it moved; the tracks
// of a group stay together; clips on locked tracks never change; a split keeps the time a track
// covers; a move keeps lengths; a trim changes only the edge it names (and what it pushes); clips
// an edit does not name, link with or push stay put; no edit throws. And starting or ending the
// video at random times of such time lines: done exactly when nothing refuses it beforehand.
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { clipEnd, TIME_EPSILON } from '../src/edit/clips.ts';
import { linkOf } from '../src/edit/links.ts';
import type { AnyClip } from '../src/edit/ops/draft.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { lockedPastEnd, videoEndsRefusal } from '../src/edit/ops/video-ends.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { audioTrack, FACTS, song, videoGroup } from './edit-fixtures.ts';
import { CTX, problemOf, scenario } from './edit-ops-fixtures.ts';
import { random } from '../../../test-support/random.ts';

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

/** An edit that has a fair chance of being accepted, from the time line as it is. */
function randomEdit(r: Rng, timeline: EditTimeline): TimelineEdit {
  const clips = clipsOf(timeline);
  const tracks = [...timeline.video, ...timeline.audio];
  if (tracks.length === 0) return { op: 'addTrack', kind: 'video', index: 0, group: null };
  const alone = r() < 0.2;
  const some = () => (clips.length === 0 ? 'none' : pick(r, clips).clip.id);
  // Sometimes a group's clips together, as a multi-selection.
  let list = [some()];
  if (timeline.groups.length > 0 && r() < 0.35) {
    const group = pick(r, timeline.groups);
    const inGroup = tracks.filter((track) => track.group === group.id);
    const ids = inGroup.flatMap((track) => track.clips.map((clip) => clip.id));
    if (ids.length > 0) list = ids;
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
        ...(list.length === 1 && r() < 0.2 ? { toTrack: pick(r, tracks).id } : {}),
        alone: alone,
      };
    case 3:
      return {
        op: 'nudge',
        clips: list,
        frames: r() < 0.5 ? -1 : 1,
        alone: alone,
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
      return {
        op: 'trim',
        clips: list,
        edge,
        to: Math.max(0, at + frames(r, 60)),
        alone: alone,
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
      return { op: 'split', clips: list, at, alone: alone };
    }
    case 8:
      return { op: 'delete', clips: list, alone: alone };
    case 9:
      return { op: 'rippleDelete', clips: list, alone: alone };
    case 10:
      return { op: 'closeGap', track: pick(r, tracks).id, at: timeAt() };
    case 11:
      return { op: 'setEnabled', clips: list, enabled: r() < 0.5, alone: alone };
    case 12:
      return { op: 'link', clips: [some(), some(), some()] };
    case 13:
      return { op: 'unlink', clips: list };
    case 14:
      return { op: 'splitAll', at: timeAt() };
    case 15:
      return { op: 'nudge', clips: list, frames: r() < 0.5 ? -1 : 1, alone };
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
    case 23:
      return timeline.groups.length === 0
        ? { op: 'setTrack', track: pick(r, tracks).id, patch: { name: 'T' } }
        : r() < 0.5
          ? { op: 'ungroup', group: pick(r, timeline.groups).id }
          : r() < 0.2
            ? { op: 'removeGroup', group: pick(r, timeline.groups).id }
            : {
                op: 'setGroup',
                group: pick(r, timeline.groups).id,
                patch:
                  r() < 0.5 ? { collapsed: r() < 0.5 } : { locked: r() < 0.3, disabled: r() < 0.3 },
              };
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
          type: 'text' as const,
          styleId: 'builtin:text.plain',
          options: {},
          theme: CLASSIC_THEME,
          anchor: 'auto' as const,
          duration: 1000 + whole(r, 40) * 20,
          replay: null,
          media: { inPoint: 0, speed: 1 },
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
      return { op: 'setClip', clip: some(), patch: { name: 'Clip', gainDb: -3 }, alone };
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

/** Checks what holds after every accepted edit, whatever the edit. */
function checkInvariants(timeline: EditTimeline): void {
  expect(problemOf(timeline)).toBeNull();
  const linked = new Set<string>();
  for (const link of timeline.links) {
    expect(link.clips.length).toBeGreaterThanOrEqual(2);
    for (const id of link.clips) {
      expect(linked.has(id), `${id} is in two links`).toBe(false);
      linked.add(id);
    }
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

/** A move, a nudge, an enable or a delete that is not `alone` takes every linked clip with the listed ones. */
function checkLinkedTogether(edit: TimelineEdit, before: EditTimeline, after: EditTimeline): void {
  if (!('clips' in edit) || ('alone' in edit && edit.alone)) return;
  if (!['move', 'nudge', 'setEnabled', 'delete'].includes(edit.op)) return;
  const was = new Map(clipsOf(before).map((entry) => [entry.clip.id, entry.clip]));
  const now = new Map(clipsOf(after).map((entry) => [entry.clip.id, entry.clip]));
  for (const link of before.links) {
    const listed = link.clips.filter((id) => edit.clips.includes(id));
    if (listed.length === 0) continue;
    const first = listed[0]!;
    for (const id of link.clips) {
      const where = `${id} of ${link.id} after ${JSON.stringify(edit)}`;
      if (edit.op === 'delete') {
        expect(now.has(id), where).toBe(false);
      } else if (edit.op === 'setEnabled') {
        expect(now.get(id)!.disabled, where).toBe(now.get(first)!.disabled);
      } else if (!(edit.op === 'move' && edit.toTrack !== undefined)) {
        expect(now.get(id)!.start - was.get(id)!.start, where).toBeCloseTo(
          now.get(first)!.start - was.get(first)!.start,
          6,
        );
      }
    }
  }
}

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
    const result = applyEdit(timeline, edit, CTX);
    expect(JSON.stringify(timeline)).toBe(before);
    if (!result.ok) {
      expect(result.reason.length).toBeGreaterThan(0);
      continue;
    }
    accepted.set(edit.op, (accepted.get(edit.op) ?? 0) + 1);
    checkInvariants(result.timeline);
    // A trim that pushes grows a clip at its front.
    const pushes = result.label.includes('pushes');
    checkEdit(edit, timeline, result.timeline, pushes);
    checkLinkedTogether(edit, timeline, result.timeline);
    if (edit.op === 'closeGap') checkRippleReach(timeline, result.timeline, edit);
    timeline = result.timeline;
  }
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
    if (link.clips.some((id) => leading.has(id))) for (const id of link.clips) allowed.add(id);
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
    if (next === undefined || !track.locked || !next.locked) continue;
    expect(JSON.stringify(next.clips), `locked ${track.id} after ${where}`).toBe(
      JSON.stringify(track.clips),
    );
  }
  const was = new Map(clipsOf(before).map((entry) => [entry.clip.id, entry.clip]));
  const now = new Map(clipsOf(after).map((entry) => [entry.clip.id, entry.clip]));
  if (edit.op === 'split' || edit.op === 'splitAll') {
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
  if (['move', 'nudge', 'closeGap', 'setEnabled', 'delete'].includes(edit.op)) {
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

/** Closing a gap changes the clips of its own track and the clips linked to those, nothing else. */
function checkRippleReach(before: EditTimeline, after: EditTimeline, edit: TimelineEdit): void {
  const entries = clipsOf(before);
  const trackId = (edit as { track: string }).track;
  const allowed = new Set(
    entries.filter((entry) => entry.track === trackId).map((entry) => entry.clip.id),
  );
  for (const link of before.links) {
    if (link.clips.some((id) => allowed.has(id))) for (const id of link.clips) allowed.add(id);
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
  base.video[1]!.locked = true;
  base.audio.push(audioTrack('music', [song('s1', 40_000, 0, 5000)]));
  base.links.unshift({ id: 'link-card', clips: ['card', 's1'], fadesLinked: true });
  return base;
}

const REAL = () =>
  buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: DEFAULT_TIMELINE_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: FACTS,
  });

/** How many random sequences to run (ORD_PROPERTY_SEEDS for a longer search). */
const SEEDS = Number(process.env.ORD_PROPERTY_SEEDS ?? 40);

describe('random sequences of edits', () => {
  const accepted = new Map<string, number>();

  it(`keep the time line valid, refuse without changing it, and take linked clips along (${SEEDS} sequences)`, () => {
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
      'splitAll',
      'removeTrack',
      'ungroup',
      'removeGroup',
      'setGroup',
      'volumePoint',
      'monitorDrag',
    ]) {
      expect(accepted.get(op) ?? 0, op).toBeGreaterThan(0);
    }
  });
});

/** A results card of `timeline` lies over what is under it, or not. */
function withBehind(r: Rng, timeline: EditTimeline): EditTimeline {
  const made = structuredClone(timeline);
  for (const track of made.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'scene' || clip.scene !== 'results') continue;
      if (r() < 0.5) clip.behind = { dim: 0.5, blur: 10 };
    }
  }
  return made;
}

/** The clips of `after` that are not where they were in `before`, for a message. */
function changes(before: EditTimeline, after: EditTimeline): string[] {
  const ends = (timeline: EditTimeline) =>
    clipsOf(timeline).map(({ clip }) => `${clip.id} ${clip.start}-${clipEnd(clip, 1)}`);
  const had = ends(before);
  const has = ends(after);
  return [...had.filter((x) => !has.includes(x)), '->', ...has.filter((x) => !had.includes(x))];
}

/** Whether `clip` of `timeline` grows with the end of the video: it shows or plays the play, or starts with it. */
function goesWithPlay(timeline: EditTimeline, clip: AnyClip): boolean {
  const plays = clipsOf(timeline).flatMap((c) => (c.clip.kind === 'playfield' ? [c.clip] : []));
  if (plays.some((play) => Math.abs(play.start - clip.start) <= TIME_EPSILON)) return true;
  if (['playfield', 'fail', 'gameplayAudio', 'storyboard', 'storyboardAudio'].includes(clip.kind)) {
    return true;
  }
  if (clip.kind === 'element') return !['text', 'image', 'video'].includes(clip.type);
  return (
    clip.kind === 'background' &&
    plays.some((play) => play.start < clipEnd(clip, 1) - 1 && clipEnd(play, 1) > clip.start + 1)
  );
}

/**
 * The video ended at `at` (`was`), then earlier (`cut`), then at `at` again (`back`): what goes
 * with the play is as long as before, and nothing else is longer than it was cut to.
 */
function checkGivenBack(
  { was, cut, back }: Record<'was' | 'cut' | 'back', EditTimeline>,
  at: number,
  where: string,
): void {
  const before = new Map(clipsOf(was).map(({ clip }) => [clip.id, clip]));
  const between = new Map(clipsOf(cut).map(({ clip }) => [clip.id, clip]));
  // Also of clips switched off: the card and what goes with it can be.
  const stop = Math.max(...clipsOf(was).map(({ clip }) => clipEnd(clip, 1)));
  const results = clipsOf(was).filter(
    ({ clip }) => clip.kind === 'scene' && clip.scene === 'results',
  );
  const card = results.find(({ clip }) => Math.abs(clip.start - at) <= TIME_EPSILON)?.clip.id ?? '';
  for (const { clip } of clipsOf(back)) {
    const [first, short] = [before.get(clip.id)!, between.get(clip.id)!];
    const name = `${clip.id} (${where})`;
    const [end, had] = [clipEnd(clip, 1), clipEnd(first, 1)];
    expect(clip.start, name).toBeCloseTo(first.start, 6);
    // The song of the card can stay where the play's sound stops, though it goes with the card.
    const within = clip.kind === 'song' && first.start >= at - TIME_EPSILON;
    const cardSong = within && linkOf(was, clip.id)?.clips.includes(card) === true;
    const wentWithCard = cardSong || Math.abs(short.start - first.start) > TIME_EPSILON;
    if (wentWithCard || goesWithPlay(cut, short)) {
      expect(end, name).toBeGreaterThanOrEqual(had - TIME_EPSILON);
      expect(end, name).toBeLessThanOrEqual(stop + TIME_EPSILON);
      // One that ended by itself between the two times cannot be told from one cut there.
      if ([at, stop].some((time) => Math.abs(had - time) <= TIME_EPSILON)) {
        expect(end, name).toBeCloseTo(had, 6);
      }
    } else {
      expect(end, name).toBeCloseTo(clipEnd(short, 1), 6);
    }
  }
}

describe('starting and ending the video at random times', () => {
  it('keeps the time line valid, leaves locked tracks, and ends every other one within the video', () => {
    let started = 0;
    let ended = 0;
    let undone = 0;
    let ranOn = 0;
    for (let seed = 1; seed <= SEEDS * 3; seed++) {
      const r = random(seed);
      let timeline = withBehind(r, REAL());
      for (let step = 0; step < 25; step++) {
        const ends = r() < 0.4;
        const last = Math.max(...clipsOf(timeline).map(({ clip }) => clipEnd(clip, 1)), 1000);
        const at = whole(r, last / 20) * 20;
        const edit: TimelineEdit = ends
          ? { op: r() < 0.6 ? 'endVideoAt' : 'startVideoAt', at }
          : randomEdit(r, timeline);
        const result = applyEdit(timeline, edit, CTX);
        if (edit.op === 'endVideoAt' || edit.op === 'startVideoAt') {
          const which = edit.op === 'endVideoAt' ? 'end' : 'start';
          const refusal = videoEndsRefusal(timeline, at, which, CTX.frameMs);
          if (refusal !== null) expect(result).toEqual({ ok: false, reason: refusal });
        }
        if (!result.ok) continue;
        checkInvariants(result.timeline);
        checkEdit(edit, timeline, result.timeline, result.label.includes('pushes'));
        if (edit.op === 'startVideoAt') started++;
        if (edit.op === 'endVideoAt') {
          ended++;
          const again = applyEdit(result.timeline, edit, CTX);
          expect(
            again.ok ? changes(result.timeline, again.timeline) : again.reason,
            `seed ${seed}, step ${step}, at ${at}`,
          ).toBe('The video already ends here');
          const cards = clipsOf(result.timeline).filter(
            ({ clip }) => clip.kind === 'scene' && Math.abs(clip.start - at) <= TIME_EPSILON,
          );
          const lay: TimelineEdit = {
            op: 'setBehind',
            clips: cards.map(({ clip }) => clip.id),
            patch: { dim: 0.7, blur: 28 },
          };
          const lying = applyEdit(result.timeline, lay, CTX);
          const under = lying.ok ? applyEdit(lying.timeline, edit, CTX) : lying;
          if (under.ok) {
            ranOn++;
            checkInvariants(under.timeline);
            const twice = applyEdit(under.timeline, edit, CTX);
            expect(
              twice.ok ? changes(under.timeline, twice.timeline) : twice.reason,
              `under the card: seed ${seed}, step ${step}, at ${at}`,
            ).toBe('The video already ends here');
          }
          expect(lockedPastEnd(result.timeline).every((name) => /^[AV]\d/.test(name))).toBe(true);
          const nearer = applyEdit(result.timeline, { op: 'endVideoAt', at: at - 400 }, CTX);
          const back = nearer.ok ? applyEdit(nearer.timeline, edit, CTX) : nearer;
          if (nearer.ok && back.ok) {
            undone++;
            const where = `seed ${seed}, step ${step}, at ${at}`;
            const steps = { was: result.timeline, cut: nearer.timeline, back: back.timeline };
            checkGivenBack(steps, at, where);
          }
        }
        timeline = result.timeline;
      }
    }
    expect(started).toBeGreaterThan(20);
    expect(ended).toBeGreaterThan(50);
    expect(undone).toBeGreaterThan(20);
    expect(ranOn).toBeGreaterThan(20);
  });
});
