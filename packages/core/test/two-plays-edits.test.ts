import { describe, expect, it } from 'vitest';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditCheckContext } from '../src/edit/check-refs.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type {
  AudioClip,
  EditTimeline,
  PlayfieldClip,
  VideoClip,
} from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { DEFAULT_PLAYFIELD_LOOK } from '../src/edit/playfield-look.ts';
import { extentOf, playOf } from '../src/edit/plays.ts';
import type { PlayNumber } from '../src/edit/plays.ts';
import { random } from '../../../test-support/random.ts';
import { element, gameplay, playAudio, videoTrack } from './edit-fixtures.ts';
import { clipOf, CTX } from './edit-ops-fixtures.ts';
import {
  alone,
  BOTH,
  FIRST_TRACKS,
  factsAlone,
  ofSecond,
  SECOND_TRACKS,
  sideBySide,
  twoPlays,
} from './two-plays-fixtures.ts';

const CONTEXT: EditContext = { ...CTX, facts: BOTH };
const PLAYS = [1, 2] as const;
const CHECK: EditCheckContext = { looks: 'stored', assets: [], severalPlays: true };

function apply(value: EditTimeline, edit: TimelineEdit): EditTimeline {
  const before = JSON.stringify(value);
  const result = applyEdit(value, edit, CONTEXT);
  expect(JSON.stringify(value)).toBe(before);
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  expect(editTimelineProblem(result.timeline, CHECK)).toBeNull();
  return result.timeline;
}

const tracksOf = (value: EditTimeline) => [...value.video, ...value.audio];

function clipsOn(value: EditTimeline, tracks: readonly string[]): (VideoClip | AudioClip)[] {
  return tracksOf(value)
    .filter((track) => tracks.includes(track.id))
    .flatMap((track) => track.clips as (VideoClip | AudioClip)[]);
}

/** From where `clip` reads the replay, beatmap ms; null when it reads none. */
function readBy(clip: VideoClip | AudioClip): number | null {
  if (clip.kind === 'playfield') return clip.inPoint;
  if (clip.kind === 'gameplayAudio' && clip.part === 'play') return clip.inPoint;
  return clip.kind === 'element' ? (clip.replay?.inPoint ?? null) : null;
}

/** The tracks of `value` with their clips' ids left out: a new clip's id counts those of every play. */
const shapeOf = (value: EditTimeline) =>
  JSON.stringify([value.video, value.audio], (key, item: unknown) =>
    key === 'id' || key === 'left' || key === 'right' || key === 'clip' ? undefined : item,
  );

describe('the edits of a time line with two plays', () => {
  it('stop an edge at the range of the clip’s own play', () => {
    const value = sideBySide();
    for (const [index, clip] of [
      [1, gameplay('g1', 10_000, 8000, 31_000)],
      [2, ofSecond(gameplay('g2', 10_000, 8000, 31_000))],
    ] as const) {
      Object.assign(value.video[index]!, { clips: [clip], transitions: [] });
    }
    value.audio = [];
    value.links = [];
    const trim = (id: string, to: number) =>
      applyEdit(value, { op: 'trim', clips: [id], edge: 'start', to, alone: false }, CONTEXT);
    expect(trim('g1', 3000).ok).toBe(true);
    expect(trim('g2', 7000).ok).toBe(true);
    expect(trim('g2', 6900)).toMatchObject({
      ok: false,
      reason: expect.stringContaining('the replay begins there'),
    });
    const moved = apply(value, { op: 'setReplay', clips: ['e1', 'e2'], patch: { startsAt: 1000 } });
    expect(clipOf(moved, 'e1')).toMatchObject({ replay: { inPoint: 1000 } });
    // An element reads the plays as a whole, which begin with the first one.
    expect(clipOf(moved, 'e2')).toMatchObject({ replay: { inPoint: 1000 }, play: 2 });
  });

  it('stop the song at the range of both plays, and the sound of the second at its own', () => {
    const value = sideBySide();
    value.video = value.video.slice(0, 1);
    value.links = [];
    value.playExtent.start = 9000;
    value.others![0]!.playExtent.start = 3000;
    value.audio[0]!.clips = [playAudio('s1', 10_000, 9000, 31_000)];
    value.audio[1]!.clips = [ofSecond(playAudio('s2', 10_000, 9000, 31_000))];
    const trim = (id: string, to: number) =>
      applyEdit(value, { op: 'trim', clips: [id], edge: 'start', to, alone: false }, CONTEXT);
    expect(trim('s1', 4000).ok).toBe(true);
    expect(trim('s1', 3900).ok).toBe(false);
    value.playExtent.start = 3000;
    value.others![0]!.playExtent.start = 9000;
    expect(trim('s1', 4000).ok).toBe(true);
    expect(trim('s2', 9900).ok).toBe(false);
  });

  it('split a clip into two of its play', () => {
    const value = apply(sideBySide(), { op: 'split', clips: ['g2'], at: 20_000, alone: false });
    for (const track of SECOND_TRACKS.filter((id) => id !== 'hud-two')) {
      expect(clipsOn(value, [track]).map((clip) => playOf(clip))).toEqual([2, 2, 2]);
    }
    expect(clipsOn(value, FIRST_TRACKS).map((clip) => playOf(clip))).not.toContain(2);
  });

  it('give a new element the play of the playfield it is put over, and its moment', () => {
    const value = sideBySide();
    const [first] = value.video[1]!.clips;
    value.video[1]!.clips = [first!];
    value.video[1]!.id = 'playfield';
    value.video[1]!.transitions = [];
    value.audio[0]!.clips.pop();
    value.links = value.links.filter((link) => link.id !== 'link-g1b');
    const added = (at: number) => {
      const result = applyEdit(value, { op: 'addElement', type: 'combo', at }, CONTEXT);
      if (!result.ok) throw new Error(result.reason);
      return clipOf(result.timeline, result.select![0]!);
    };
    expect(added(10_000)).not.toHaveProperty('play');
    expect(added(35_000)).toMatchObject({
      play: 2,
      start: 7000,
      replay: { inPoint: 5000 },
    });
  });

  it('take the play, the times and the skin of a new element from the playfield under it', () => {
    const value = sideBySide();
    value.video[1]!.id = 'playfield';
    value.video[1]!.clips = [gameplay('g1', 3000, 1000, 11_000)];
    value.video[1]!.transitions = [];
    value.audio = [];
    value.links = [];
    const [g2] = value.video[2]!.clips as [PlayfieldClip];
    g2.look.skinId = 'builtin:neon';
    const seen = (start: number) => ({ appears: { skip: [{ start, end: start + 2000 }] } });
    const context: EditContext = {
      ...CONTEXT,
      facts: twoPlays(
        { ...BOTH.first, ...seen(6000) },
        { ...BOTH.others[0]!.facts, ...seen(8000) },
      ),
    };
    const added = (type: 'skip' | 'text', at: number) => {
      const result = applyEdit(value, { op: 'addElement', type, at }, context);
      if (!result.ok) throw new Error(result.reason);
      return clipOf(result.timeline, result.select![0]!);
    };
    expect(added('skip', 5000)).toMatchObject({
      start: 8000,
      skinId: DEFAULT_PLAYFIELD_LOOK.skinId,
    });
    expect(added('skip', 20_000)).toMatchObject({
      play: 2,
      start: 10_000,
      replay: { inPoint: 8000 },
      skinId: 'builtin:neon',
    });
    expect(added('text', 5000)).not.toHaveProperty('play');
    expect(added('text', 20_000)).toMatchObject({ play: 2, replay: { inPoint: 18_000 } });
  });

  it('take the skin of its own play for an element that comes to a style of the skin', () => {
    const value = sideBySide();
    (value.video[2]!.clips[0] as PlayfieldClip).look.skinId = 'builtin:neon';
    const classic = { styleId: 'builtin:score.classic' };
    value.video.push(
      videoTrack('score-1', [element('n1', 'score', 10_000, 1000, classic)]),
      videoTrack('score-2', [ofSecond(element('n2', 'score', 10_000, 1000, classic))]),
    );
    const styled = apply(value, {
      op: 'setLook',
      clips: ['n1', 'n2'],
      styleId: 'builtin:score.skin',
    });
    expect(clipOf(styled, 'n1')).toMatchObject({ skinId: DEFAULT_PLAYFIELD_LOOK.skinId });
    expect(clipOf(styled, 'n2')).toMatchObject({ skinId: 'builtin:neon' });
  });

  it('match an element with the play it reads', () => {
    const value = sideBySide();
    value.video[2]!.clips = [ofSecond(gameplay('g2', 9000, 5000, 40_000))];
    value.links = value.links.filter((link) => !['link-f2', 'link-g2'].includes(link.id));
    value.audio[1]!.clips = [];
    value.video.push(
      videoTrack('more', [
        element('n1', 'combo', 8000, 1000),
        ofSecond(element('n2', 'combo', 10_000, 1000)),
      ]),
    );
    const read = apply(value, {
      op: 'setReplay',
      clips: ['n1', 'n2'],
      patch: { source: 'replay' },
    });
    expect(clipOf(read, 'n1')).toMatchObject({ replay: { inPoint: 6000 } });
    expect(clipOf(read, 'n2')).toMatchObject({ replay: { inPoint: 6000 }, play: 2 });
    const elsewhere = apply(read, {
      op: 'setReplay',
      clips: ['n1', 'n2'],
      patch: { startsAt: 20_000 },
    });
    const matched = apply(elsewhere, {
      op: 'setReplay',
      clips: ['n1', 'n2'],
      patch: { startsAt: 'match' },
    });
    expect(clipOf(matched, 'n1')).toMatchObject({ replay: { inPoint: 6000 } });
    expect(clipOf(matched, 'n2')).toMatchObject({ replay: { inPoint: 6000 }, play: 2 });
  });

  it('read an element past its own play at the moment the plays have come to', () => {
    const value = sideBySide();
    value.video.push(
      videoTrack('more', [
        ofSecond(element('before', 'combo', 0, 1000)),
        ofSecond(element('last', 'combo', 41_500, 1000)),
      ]),
    );
    const read = apply(value, {
      op: 'setReplay',
      clips: ['before', 'last'],
      patch: { source: 'replay' },
    });
    expect(clipOf(read, 'before')).toMatchObject({ replay: { inPoint: 1000 } });
    expect(clipOf(read, 'last')).toMatchObject({ replay: { inPoint: 39_500 } });
  });

  it('do to one play what they do to it alone, and nothing to the other', () => {
    const r = random(20_261);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(r() * items.length)]!;
    const done = new Map<string, number>();
    for (let round = 0; round < 60; round++) {
      let value = sideBySide();
      // An element reads the plays as a whole: with the two as long, that is what it reads alone.
      value.playExtent = { start: 1000, end: 61_000 };
      value.others![0]!.playExtent = { start: 1000, end: 61_000 };
      const undone: { before: EditTimeline; text: string }[] = [];
      for (let step = 0; step < 14; step++) {
        const play: PlayNumber = pick(PLAYS);
        const own = play === 1 ? FIRST_TRACKS : SECOND_TRACKS;
        const other = play === 1 ? SECOND_TRACKS : FIRST_TRACKS;
        const clips = clipsOn(value, own);
        if (clips.length === 0) break;
        const clip = pick(clips);
        const { start } = clip;
        const end = clipEnd(clip, value.clockRate);
        const at = Math.round((start + r() * (end - start)) / 20) * 20;
        const by = Math.round((r() - 0.5) * 1500) * 20;
        const alone_ = r() < 0.4;
        const edit = pick<TimelineEdit>([
          { op: 'split', clips: [clip.id], at, alone: alone_ },
          { op: 'split', clips: [clip.id], at, alone: alone_ },
          {
            op: 'trim',
            clips: [clip.id],
            edge: 'start',
            to: Math.max(0, start + by),
            alone: alone_,
          },
          { op: 'trim', clips: [clip.id], edge: 'end', to: Math.max(0, end + by), alone: alone_ },
          { op: 'trimTogether', clips: [clip.id], edge: 'end', to: Math.max(0, end + by) },
          { op: 'move', clips: [clip.id], delta: Math.max(-start, by), alone: alone_ },
          { op: 'nudge', clips: [clip.id], frames: 1, alone: alone_ },
          { op: 'unlink', clips: [clip.id] },
          { op: 'delete', clips: [clip.id], alone: alone_ },
          ...(clip.kind === 'element'
            ? [
                {
                  op: 'setReplay',
                  clips: [clip.id],
                  patch: { startsAt: 1000 + Math.round(r() * 70_000) },
                } satisfies TimelineEdit,
              ]
            : []),
        ]);
        const result = applyEdit(value, edit, CONTEXT);
        const single = applyEdit(alone(value, play), edit, {
          ...CONTEXT,
          facts: factsAlone(BOTH, play),
        });
        const name = `round ${round}, step ${step}: ${JSON.stringify(edit)}`;
        expect(result.ok, name).toBe(single.ok);
        if (!result.ok || !single.ok) continue;
        const made = result.timeline;
        done.set(edit.op, (done.get(edit.op) ?? 0) + 1);
        expect(editTimelineProblem(made, CHECK), name).toBeNull();
        expect(JSON.stringify(clipsOn(made, other)), name).toBe(
          JSON.stringify(clipsOn(value, other)),
        );
        expect(shapeOf(alone(made, play)), name).toBe(shapeOf(single.timeline));
        for (const [tracks, number] of [
          [FIRST_TRACKS, 1],
          [SECOND_TRACKS, 2],
        ] as const) {
          const extent = extentOf(made, number);
          for (const each of clipsOn(made, tracks)) {
            expect(playOf(each), `${name} ${each.id}`).toBe(number);
            const read = readBy(each);
            // An end past the play's holds its last state, so only the start has a limit.
            if (read !== null) {
              expect(read, `${name} ${each.id}`).toBeGreaterThanOrEqual(extent.start - 1e-3);
            }
          }
        }
        undone.push({ before: value, text: JSON.stringify(value) });
        value = made;
      }
      for (const { before, text } of undone) expect(JSON.stringify(before)).toBe(text);
    }
    for (const op of ['split', 'trim', 'trimTogether', 'move', 'nudge', 'delete', 'setReplay']) {
      expect(done.get(op) ?? 0, op).toBeGreaterThan(10);
    }
  });

  it('cut and close up every track, each clip keeping its play', () => {
    const cut = apply(sideBySide(), { op: 'splitAll', at: 20_000 });
    expect(clipsOn(cut, FIRST_TRACKS)).toHaveLength(8);
    const closed = apply(cut, { op: 'rippleDelete', clips: ['g2'], alone: false });
    for (const value of [cut, closed]) {
      expect(clipsOn(value, FIRST_TRACKS).every((clip) => playOf(clip) === 1)).toBe(true);
      expect(clipsOn(value, SECOND_TRACKS).every((clip) => playOf(clip) === 2)).toBe(true);
    }
  });
});
