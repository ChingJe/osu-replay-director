import { describe, expect, it } from 'vitest';
import type { EditTimeline, Link } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { clipDuration, clipEnd, clipPlaces } from '../src/edit/clips.ts';
import { levelPartners } from '../src/edit/links.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { audioTrack, element, media, timeline, videoTrack } from './edit-fixtures.ts';
import { CTX, problemOf } from './edit-ops-fixtures.ts';

const FRAME = CTX.frameMs;
const CASES = 4000;

/** Numbers below `n`, the same on every run. */
function random(seed: number): (n: number) => number {
  let state = seed;
  return (n) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * n);
  };
}

/** Where each clip of a track starts and how long it is, frames: some touch, some do not. */
function spans(next: (n: number) => number): { start: number; duration: number }[] {
  const found = [];
  let at = next(3) === 0 ? next(30) * FRAME : 0;
  for (let count = 1 + next(5); count > 0; count--) {
    const duration = (6 + next(3) * 25 + next(20)) * FRAME;
    found.push({ start: at, duration });
    at += duration + (next(2) === 0 ? 0 : (1 + next(40)) * FRAME);
  }
  return found;
}

function randomLine(next: (n: number) => number): EditTimeline {
  const video = Array.from({ length: 1 + next(3) }, (_, t) =>
    videoTrack(
      `v${t}`,
      spans(next).map((span, n) => element(`v${t}c${n}`, 'text', span.start, span.duration)),
    ),
  );
  const audio = Array.from({ length: next(3) }, (_, t) =>
    audioTrack(
      `a${t}`,
      spans(next).map((span, n) =>
        media(`a${t}c${n}`, span.start, span.duration, { inPoint: next(80) * FRAME }),
      ),
    ),
  );
  const line = timeline({ video, audio, links: [] });
  const free = [...video, ...audio].flatMap((track) => track.clips.map((clip) => clip.id));
  const links: Link[] = [];
  for (let n = next(5); n > 0 && free.length > 1; n--) {
    const clips = Array.from({ length: Math.min(free.length, 2 + next(2)) }, () =>
      free.splice(next(free.length), 1),
    ).flat();
    links.push({ id: `link-${n}`, clips: clips.sort(), fadesLinked: true });
  }
  return { ...line, links: links.sort((a, b) => (a.id < b.id ? -1 : 1)) };
}

interface Case {
  line: EditTimeline;
  own: string[];
  edge: 'start' | 'end';
  /** Where the pressed edge was, and by how much it is asked to move (signed). */
  old: number;
  asked: number;
}

function randomCase(seed: number): Case {
  const next = random(seed);
  const line = randomLine(next);
  const ids = [...clipPlaces(line).keys()];
  const own = [...new Set(Array.from({ length: 1 + next(5) }, () => ids[next(ids.length)]!))];
  const edge = next(2) === 0 ? 'start' : 'end';
  const pressed = clipPlaces(line).get(own[0]!)!.clip;
  const old = edge === 'start' ? pressed.start : clipEnd(pressed, line.clockRate);
  const asked = (next(2) === 0 ? 1 : -1) * (1 + next(next(2) === 0 ? 400 : 30)) * FRAME;
  return { line, own, edge, old, asked };
}

const length = (line: EditTimeline, id: string): number =>
  clipDuration(clipPlaces(line).get(id)!.clip, line.clockRate);

const REFUSALS =
  /moves by a different amount|would run into|would be (shorter|longer) than|cannot start|before the beginning/;

describe('random selections, links and touching clips', () => {
  it('changes every selected clip and what is level with it by one length, or nothing', () => {
    const seen = { done: 0, stopped: 0, pushed: 0, refused: 0, alone: 0 };
    for (let seed = 1; seed <= CASES; seed++) {
      const { line, own, edge, old, asked } = randomCase(seed);
      expect(problemOf(line), `seed ${seed}`).toBeNull();
      const before = JSON.stringify(line);
      const edit: TimelineEdit = { op: 'trimTogether', clips: own, edge, to: old + asked };
      const result = applyEdit(line, edit, CTX);
      // The line handed in is what an undo goes back to.
      expect(JSON.stringify(line), `seed ${seed}`).toBe(before);
      if (!result.ok) {
        seen.refused++;
        expect(result.reason, `seed ${seed}`).toMatch(REFUSALS);
        // No shorter length would have done: the shortest there is is refused too.
        const to = old + Math.sign(asked) * FRAME;
        expect(applyEdit(line, { ...edit, to }, CTX).ok, `seed ${seed}`).toBe(false);
        continue;
      }
      seen.done++;
      // Valid: among the rest, no two clips of a track overlap.
      expect(problemOf(result.timeline), `seed ${seed}`).toBeNull();
      const places = clipPlaces(line);
      const trimmed = new Set(own.flatMap((id) => [id, ...levelPartners(line, id, places)]));
      const by = length(result.timeline, own[0]!) - length(line, own[0]!);
      const outward = edge === 'start' ? asked < 0 : asked > 0;
      expect(Math.sign(by), `seed ${seed}`).toBe(outward ? 1 : -1);
      expect(Math.abs(by), `seed ${seed}`).toBeLessThanOrEqual(Math.abs(asked) + 1e-6);
      if (result.stopped === undefined) {
        expect(Math.abs(by), `seed ${seed}`).toBeCloseTo(Math.abs(asked), 6);
      } else seen.stopped++;
      for (const id of places.keys()) {
        const change = length(result.timeline, id) - length(line, id);
        expect(change, `seed ${seed} ${id}`).toBeCloseTo(trimmed.has(id) ? by : 0, 6);
      }
      if (edge === 'end') {
        // Linked clips of different tracks that play together stay together.
        const after = clipPlaces(result.timeline);
        const shift = (id: string): number =>
          after.get(id)!.clip.start - places.get(id)!.clip.start;
        for (const link of line.links) {
          for (const a of link.clips) {
            for (const b of link.clips) {
              const [x, y] = [places.get(a)!, places.get(b)!];
              const meet = x.clip.start < clipEnd(y.clip, 1) && y.clip.start < clipEnd(x.clip, 1);
              if (x.track !== y.track && meet) {
                expect(shift(a), `seed ${seed} ${a} ${b}`).toBeCloseTo(shift(b), 6);
              }
            }
          }
        }
      }
      if (result.label.startsWith('Extend')) seen.pushed++;
      else if (line.links.length === 0) {
        // Nothing pushed or linked: the same as trimming the clips one by one.
        seen.alone++;
        let each = line;
        for (const id of own) {
          const clip = clipPlaces(each).get(id)!.clip;
          const was = edge === 'start' ? clip.start : clipEnd(clip, each.clockRate);
          const to = was + Math.sign(asked) * Math.abs(by);
          const one = applyEdit(each, { op: 'trim', clips: [id], edge, to, alone: false }, CTX);
          if (!one.ok) throw new Error(`seed ${seed}: ${one.reason}`);
          each = one.timeline;
        }
        for (const id of places.keys()) {
          const [a, b] = [each, result.timeline].map((t) => clipPlaces(t).get(id)!.clip);
          expect(a!.start, `seed ${seed} ${id}`).toBeCloseTo(b!.start, 6);
          expect(length(each, id), `seed ${seed} ${id}`).toBeCloseTo(
            length(result.timeline, id),
            6,
          );
        }
      }
    }
    // The cases are not all of one kind.
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(CASES / 20);
  });

  it('goes no further than asked for exactly the length it stopped at', () => {
    let stopped = 0;
    for (let seed = 1; seed <= CASES; seed++) {
      const { line, own, edge, old, asked } = randomCase(seed);
      const far = applyEdit(line, { op: 'trimTogether', clips: own, edge, to: old + asked }, CTX);
      if (!far.ok || far.stopped === undefined) continue;
      stopped++;
      const by = Math.abs(length(far.timeline, own[0]!) - length(line, own[0]!));
      const to = old + Math.sign(asked) * by;
      const there = applyEdit(line, { op: 'trimTogether', clips: own, edge, to }, CTX);
      expect(there.ok && there.timeline, `seed ${seed}`).toEqual(far.timeline);
      const past = applyEdit(
        line,
        { op: 'trimTogether', clips: own, edge, to: to + Math.sign(asked) * FRAME },
        CTX,
      );
      expect(past.ok && past.timeline, `seed ${seed}`).toEqual(far.timeline);
    }
    expect(stopped).toBeGreaterThan(CASES / 20);
  });
});
