/** Changing the play a clip reads: the clip keeps all else, and the other clips keep everything. */
import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip, PlayfieldClip } from '../src/edit/edit-timeline.ts';
import type { EditContext } from '../src/edit/ops/timeline-edit.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { clipPlaces } from '../src/edit/clips.ts';
import { isOfOnePlay } from '../src/edit/two-plays-sides.ts';
import { element, facts, scene } from './edit-fixtures.ts';
import { CTX, ok } from './edit-ops-fixtures.ts';
import { newVideo, twoPlays } from './two-plays-fixtures.ts';

const PASSED = facts({});
const FAILED = facts({ end: 40_000, failTime: 40_000 });
const context: EditContext = { ...CTX, facts: twoPlays(FAILED, PASSED) };

const setPlay = (timeline: EditTimeline, clips: string[], play: 1 | 2, ctx = context) =>
  applyEdit(timeline, { op: 'setPlay', clips, play }, ctx);
const clipsOf = (timeline: EditTimeline) =>
  new Map([...clipPlaces(timeline)].map(([id, { clip }]) => [id, clip]));

describe('the play of a clip', () => {
  it('is written to each clip named, which keeps the rest, and to no other', () => {
    const before = newVideo(FAILED, PASSED);
    const ids = ['accuracy-1-clip', 'playfield-1', 'gameplay-audio-1', 'player-info-2-clip'];
    const { timeline, label } = ok(before, { op: 'setPlay', clips: ids, play: 2 }, context);
    expect(label).toBe('Player of 4 clips');
    const was = clipsOf(before);
    for (const [id, clip] of clipsOf(timeline)) {
      expect(clip).toEqual(ids.includes(id) ? { ...was.get(id)!, play: 2 } : was.get(id));
    }
    const back = ok(timeline, { op: 'setPlay', clips: ids, play: 1 }, context).timeline;
    expect('play' in clipsOf(back).get('playfield-1')!).toBe(false);
    expect('play' in clipsOf(back).get('player-info-2-clip')!).toBe(false);
    expect(ok(before, { op: 'setPlay', clips: ['playfield-1'], play: 2 }, context).label).toBe(
      'Player of ‘Playfield’',
    );
  });

  it('takes a failure to a play that failed alone', () => {
    const before = newVideo(FAILED, PASSED);
    for (const id of ['fail', 'fail-audio']) {
      expect(setPlay(before, [id], 2)).toEqual({ ok: false, reason: 'That play did not fail' });
    }
    const both = twoPlays(FAILED, FAILED);
    const other = newVideo(FAILED, FAILED);
    ok(other, { op: 'setPlay', clips: ['fail', 'fail-audio'], play: 2 }, { ...CTX, facts: both });
  });

  it('starts a clip no earlier than its play, in step with the others', () => {
    const late = facts({ start: 3000 });
    const ctx = { ...CTX, facts: twoPlays(PASSED, late) };
    const before = newVideo(PASSED, late);
    const ids = ['accuracy-1-clip', 'playfield-1', 'gameplay-audio-1'];
    const clips = clipsOf(ok(before, { op: 'setPlay', clips: ids, play: 2 }, ctx).timeline);
    expect(clips.get('playfield-1')).toMatchObject({
      start: 2000,
      inPoint: 3000,
      outPoint: 61_000,
    });
    expect(clips.get('gameplay-audio-1')).toMatchObject({ start: 2000, inPoint: 3000 });
    // An element reads the plays as a whole, whichever it shows.
    expect(clips.get('accuracy-1-clip')).toMatchObject({
      start: 0,
      duration: 60_000,
      replay: { inPoint: 1000 },
    });
    const early = structuredClone(before);
    const short = clipsOf(early).get('playfield-1') as PlayfieldClip;
    Object.assign(short, { outPoint: short.inPoint + 1500 });
    expect(setPlay(early, ['playfield-1'], 2, ctx)).toMatchObject({
      ok: false,
      reason: '‘Playfield’ would be shorter than 0.50 s',
    });
  });

  it('keeps the keyframes where they are in the video, and fades no longer than what is left', () => {
    const late = facts({ start: 3000, clockRate: 1.5 });
    const first = facts({ clockRate: 1.5 });
    const ctx = { ...CTX, facts: twoPlays(first, late) };
    const before = structuredClone(newVideo(first, late));
    const playfield = clipsOf(before).get('playfield-1') as PlayfieldClip;
    const figures = clipsOf(before).get('accuracy-1-clip') as ElementClip;
    for (const { transform, start } of [playfield, figures]) {
      transform.position.keys = [5000, 6000].map((at, n) => ({
        id: `k${n}`,
        at: at - start,
        value: [n, n],
        curve: [0, 0, 1, 1],
      }));
    }
    const cut = 2000 / 1.5;
    Object.assign(playfield, {
      outPoint: playfield.inPoint + (cut + 400) * 1.5,
      fadeInMs: 200,
      fadeOutMs: 1000,
    });
    const ids = [playfield.id, figures.id];
    const after = clipsOf(ok(before, { op: 'setPlay', clips: ids, play: 2 }, ctx).timeline);
    // The element is not cut: it reads from the first of the plays' starts.
    for (const id of ids) {
      const { start, transform } = after.get(id) as PlayfieldClip | ElementClip;
      const moved = id === playfield.id ? cut : 0;
      expect(start).toBeCloseTo(clipsOf(before).get(id)!.start + moved);
      const [one, two] = transform.position.keys;
      expect(start + one!.at).toBeCloseTo(5000);
      expect(start + two!.at).toBeCloseTo(6000);
    }
    const { fadeInMs, fadeOutMs } = after.get(playfield.id)!;
    expect([fadeInMs, Math.round(fadeOutMs)]).toEqual([200, 200]);
  });

  it('leaves a sound given to the first play its start, where the song has begun', () => {
    const late = facts({ start: 3000 });
    const ctx = { ...CTX, facts: twoPlays(late, PASSED) };
    const before = newVideo(late, PASSED);
    const { timeline } = ok(before, { op: 'setPlay', clips: ['gameplay-audio-2'], play: 1 }, ctx);
    const { play: _, ...was } = clipsOf(before).get('gameplay-audio-2')! as { play?: 2 };
    expect(clipsOf(timeline).get('gameplay-audio-2')).toEqual(was);
  });

  it('is of no comparison, background or plain text, and needs a play the video has', () => {
    const before = newVideo(FAILED, PASSED);
    for (const id of ['comparison-clip', 'background-gameplay']) {
      const reason = expect.stringMatching(/is of no one play$/);
      expect(setPlay(before, [id], 2)).toEqual({ ok: false, reason });
    }
    const { others: _, ...one } = before;
    expect(setPlay(one, ['playfield-1'], 2)).toMatchObject({ ok: false });
    const locked = structuredClone(before);
    locked.video.find(({ id }) => id === 'accuracy-1')!.locked = true;
    expect(setPlay(locked, ['accuracy-1-clip'], 2)).toMatchObject({ ok: false });
  });

  it('is asked of what shows one play', () => {
    const at = { replay: { inPoint: 1000 } };
    const written = (value: string) =>
      element('t', 'text', 0, 1000, { ...at, options: { text: value } });
    expect(isOfOnePlay(element('e', 'pp', 0, 1000))).toBe(true);
    expect(isOfOnePlay(written('By {player}'))).toBe(true);
    expect(isOfOnePlay(written('Grand final'))).toBe(false);
    expect(isOfOnePlay(element('v', 'video', 0, 1000))).toBe(false);
    expect(isOfOnePlay(element('c', 'comparison', 0, 1000, at))).toBe(false);
    expect(isOfOnePlay(scene('s', 0, 1000))).toBe(false);
  });
});
