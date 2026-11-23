import { describe, expect, it } from 'vitest';
import type {
  EditTimeline,
  ElementClip,
  GameplayAudioClip,
  PlayfieldClip,
  MediaAudioClip,
  SceneClip,
} from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { MAX_VIDEO_MS } from '../src/edit/limits.ts';
import { fail, gameplay, media, playAudio } from './edit-fixtures.ts';
import { clipOf, idsOf, ok, refused, scenario } from './edit-ops-fixtures.ts';

function locked(timeline: EditTimeline, trackId: string): EditTimeline {
  const copy = structuredClone(timeline);
  [...copy.video, ...copy.audio].find((track) => track.id === trackId)!.locked = true;
  return copy;
}

const trim = (clip: string, edge: 'start' | 'end', to: number, extra = {}): TimelineEdit => ({
  op: 'trim',
  clips: [clip],
  edge,
  to,
  alone: false,
  ...extra,
});

describe('trim', () => {
  it('trims an end inward and leaves a gap', () => {
    const result = ok(scenario(), trim('e1', 'end', 7000));
    expect((clipOf(result.timeline, 'e1') as ElementClip).duration).toBe(2000);
    expect(result.label).toBe('Trim ‘Text’');
  });

  it('trims a start: the keyframes stay where they were in video time', () => {
    const base = scenario();
    const e1 = base.video[1]!.clips[0] as ElementClip;
    e1.transform.opacity = {
      value: 1,
      keys: [
        { id: 'k1', at: 1000, value: 0, curve: [0, 0, 1, 1] },
        { id: 'k2', at: 2000, value: 1, curve: [0, 0, 1, 1] },
      ],
    };
    const result = ok(base, trim('e1', 'start', 6000));
    const trimmed = clipOf(result.timeline, 'e1') as ElementClip;
    expect([trimmed.start, trimmed.duration]).toEqual([6000, 2000]);
    expect(trimmed.transform.opacity.keys.map((key) => key.at)).toEqual([0, 1000]);
    // A text clip draws nothing from a file, but its anchor advances like any clip's.
    expect(trimmed.media.inPoint).toBe(1000);
  });

  it('extends the start of a clip that draws no file below 0: it has no source to run out of', () => {
    const result = ok(scenario(), trim('e1', 'start', 4000));
    const grown = clipOf(result.timeline, 'e1') as ElementClip;
    expect([grown.start, grown.duration, grown.media.inPoint]).toEqual([4000, 4000, -1000]);
    // The origin (start − inPoint) is unchanged, so the content did not move.
    expect(grown.start - grown.media.inPoint).toBe(5000);
  });

  it('extends a text clip with a linked sound: the sound follows', () => {
    const base = scenario();
    (base.video[1]!.clips[0] as ElementClip).media.inPoint = 2000;
    base.audio[1]!.clips.push(media('m2', 5000, 3000, { inPoint: 2000 }));
    base.links.unshift({ id: 'link-a1', clips: ['e1', 'm2'], fadesLinked: true });
    const result = ok(base, trim('e1', 'start', 3000));
    expect((clipOf(result.timeline, 'e1') as ElementClip).media.inPoint).toBe(0);
    expect((clipOf(result.timeline, 'm2') as MediaAudioClip).inPoint).toBe(0);
    // Past that the sound's file begins: the text may go on, the sound may not.
    expect(refused(base, trim('e1', 'start', 2000))).toMatch(/cannot start earlier/);
  });

  it('refuses a start trim past the beginning of a file the element shows', () => {
    expect(refused(scenario(), trim('v1', 'start', 29_000))).toMatch(
      /cannot start earlier: its file begins there/,
    );
  });

  it('moves the in-point of gameplay with a start trim, and its linked sound follows', () => {
    const result = ok(scenario(), trim('g2', 'start', 22_000));
    const g2 = clipOf(result.timeline, 'g2') as PlayfieldClip;
    const pa2 = clipOf(result.timeline, 'pa2') as GameplayAudioClip & { part: 'play' };
    expect([g2.start, g2.inPoint, g2.outPoint]).toEqual([22_000, 23_000, 41_000]);
    expect([pa2.start, pa2.inPoint, pa2.outPoint]).toEqual([22_000, 23_000, 41_000]);
  });

  it('scales a gameplay trim by the clock rate', () => {
    const base = scenario();
    base.clockRate = 2;
    base.video[0]!.clips = [gameplay('g1', 0, 1000, 21_000)];
    base.audio[0]!.clips = [playAudio('pa1', 0, 1000, 21_000)];
    base.links = [{ id: 'link-g1', clips: ['g1', 'pa1'], fadesLinked: true }];
    base.video[2]!.clips = [];
    base.audio[1]!.clips = [];
    const result = ok(base, trim('g1', 'end', 8000));
    expect((clipOf(result.timeline, 'g1') as PlayfieldClip).outPoint).toBe(17_000);
  });

  it('leaves the partner alone with alone', () => {
    const result = ok(scenario(), trim('g2', 'start', 22_000, { alone: true }));
    expect(clipOf(result.timeline, 'pa2')!.start).toBe(20_000);
  });

  it('does not trim a linked clip that covers other time', () => {
    const slipped = ok(scenario(), { op: 'move', clips: ['pa2'], delta: 20, alone: true }).timeline;
    const result = ok(slipped, trim('g2', 'start', 22_000));
    expect(clipOf(result.timeline, 'pa2')!.start).toBe(20_020);
  });

  it('trims every linked clip that covers the same time, and not the others of the link', () => {
    // `e2` (12–14 s) is linked with `v1` and `m1` (30–38 s): the trim of `v1` leaves it alone.
    const base = ok(scenario(), { op: 'link', clips: ['e2', 'v1'] }).timeline;
    const result = ok(base, trim('v1', 'start', 31_000));
    expect(clipOf(result.timeline, 'v1')!.start).toBe(31_000);
    expect(clipOf(result.timeline, 'm1')!.start).toBe(31_000);
    expect(clipOf(result.timeline, 'e2')!.start).toBe(12_000);
  });

  it('trims a media clip with its file position and its partner', () => {
    const result = ok(scenario(), trim('v1', 'start', 31_000));
    expect((clipOf(result.timeline, 'v1') as ElementClip).media.inPoint).toBe(1000);
    expect((clipOf(result.timeline, 'm1') as MediaAudioClip).inPoint).toBe(1000);
  });

  it('extends an end into a touching clip and pushes the later clips and their partners', () => {
    const result = ok(scenario(), trim('g1', 'end', 21_000));
    expect(result.label).toBe('Extend ‘Playfield’ (pushes 1.00 s)');
    expect((clipOf(result.timeline, 'g1') as PlayfieldClip).outPoint).toBe(22_000);
    expect(clipOf(result.timeline, 'pa1')).toMatchObject({ outPoint: 22_000 });
    expect(clipOf(result.timeline, 'g2')!.start).toBe(21_000);
    expect(clipOf(result.timeline, 'card')!.start).toBe(41_000);
    expect(clipOf(result.timeline, 'pa2')!.start).toBe(21_000);
    // Other tracks stay where they are.
    expect(clipOf(result.timeline, 'v1')!.start).toBe(30_000);
  });

  it('extends a start into a touching clip: the clip keeps its start and the rest is pushed', () => {
    const result = ok(scenario(), trim('g2', 'start', 19_000));
    const g2 = clipOf(result.timeline, 'g2') as PlayfieldClip;
    expect([g2.start, g2.inPoint, g2.outPoint]).toEqual([20_000, 20_000, 41_000]);
    expect(clipOf(result.timeline, 'card')!.start).toBe(41_000);
    expect(result.label).toContain('pushes 1.00 s');
  });

  it('pushing a start edge trims the linked clips that cover the same time with it, and only those', () => {
    const together = ok(scenario(), trim('g2', 'start', 19_000));
    expect(clipOf(together.timeline, 'pa2')).toMatchObject({ start: 20_000, inPoint: 20_000 });
    // A partner that does not cover the same time is not trimmed with it.
    const slipped = ok(scenario(), { op: 'move', clips: ['pa2'], delta: 20, alone: true }).timeline;
    const result = ok(slipped, trim('g2', 'start', 19_000));
    expect(clipOf(result.timeline, 'pa2')!.start).toBe(20_020);
  });

  it('fills a gap without pushing when nothing touches the edge', () => {
    const result = ok(scenario(), trim('card', 'end', 47_000));
    expect((clipOf(result.timeline, 'card') as SceneClip).duration).toBe(7000);
    expect(result.label).toBe('Trim ‘Player card’');
  });

  it('refuses a clip that is too short, or before the start of its source', () => {
    expect(refused(scenario(), trim('g1', 'end', 200))).toContain('shorter than 0.50 s');
    expect(refused(scenario(), trim('g1', 'start', -20))).toContain('before the beginning');
    // A card may be as long as the longest video (a card is lengthened with the video).
    expect(refused(scenario(), trim('card', 'end', MAX_VIDEO_MS + 41_000))).toContain(
      'longer than 21600.00 s',
    );
    expect(refused(scenario(), trim('v1', 'start', 29_000))).toContain('its file begins there');
    expect(refused(scenario(), trim('e1', 'end', 5020))).toContain('shorter than 0.10 s');
  });

  it('lengthens a play past the replay’s end, and its sound with it', () => {
    // The replay ends at 61 s (beatmap): the picture holds its last state from there.
    const result = ok(scenario(), trim('g2', 'end', 65_000));
    expect((clipOf(result.timeline, 'g2') as { outPoint: number }).outPoint).toBe(66_000);
    expect(clipOf(result.timeline, 'pa2')).toMatchObject({ outPoint: 66_000 });
  });

  it('refuses nothing to trim, a locked track and a locked partner', () => {
    expect(refused(scenario(), trim('e1', 'end', 8000))).toBe('Nothing to trim');
    expect(refused(locked(scenario(), 'over'), trim('e1', 'end', 7000))).toBe('V2 is locked');
    expect(refused(locked(scenario(), 'voice'), trim('v1', 'end', 37_000))).toContain(
      'linked to a moving clip, but A2 is locked',
    );
  });

  it('refuses a push that makes the partner run into a clip, or whose partner track is locked', () => {
    const base = scenario();
    base.audio[0]!.clips.push(media('blk', 40_500, 1000, { name: 'blocker' }));
    expect(refused(base, trim('g1', 'end', 21_000))).toBe(
      '‘Game audio’ (linked, on A1) would run into ‘blocker’. Unlink it or make room first.',
    );
    expect(refused(locked(scenario(), 'game'), trim('g1', 'end', 21_000))).toContain(
      'A1 is locked',
    );
  });

  it('refuses to trim the start of a failure effect', () => {
    const base = scenario();
    base.video[0]!.clips.push(fail('f1', 50_000));
    expect(refused(base, trim('f1', 'start', 50_500))).toContain('starts where the failure does');
    expect(ok(base, trim('f1', 'end', 51_000)).timeline).toBeDefined();
  });

  it('keeps a sound clip’s fades inside its new length', () => {
    const base = scenario();
    const m1 = base.audio[1]!.clips[0] as MediaAudioClip;
    m1.fadeInMs = 3000;
    m1.fadeOutMs = 3000;
    const result = ok(base, trim('m1', 'end', 32_000, { alone: true }));
    const trimmed = clipOf(result.timeline, 'm1') as MediaAudioClip;
    expect(trimmed.fadeInMs + trimmed.fadeOutMs).toBeLessThanOrEqual(2000);
  });
});

describe('split', () => {
  const split = (clips: string[], at: number, alone = false): TimelineEdit => ({
    op: 'split',
    clips,
    at,
    alone,
  });

  it('splits a clip into two that touch; the keyframes get a key at the cut each', () => {
    const base = scenario();
    const e1 = base.video[1]!.clips[0] as ElementClip;
    e1.transform.opacity = {
      value: 1,
      keys: [
        { id: 'k1', at: 0, value: 0, curve: [0, 0, 1, 1] },
        { id: 'k2', at: 2000, value: 1, curve: [0, 0, 1, 1] },
      ],
    };
    const result = ok(base, split(['e1'], 6000));
    const left = clipOf(result.timeline, 'e1') as ElementClip;
    const rightId = result.select![0]!;
    const right = clipOf(result.timeline, rightId) as ElementClip;
    expect([left.start, left.duration, right.start, right.duration]).toEqual([
      5000, 1000, 6000, 2000,
    ]);
    expect(left.transform.opacity.keys.map((key) => [key.at, key.value])).toEqual([
      [0, 0],
      [1000, 0.5],
    ]);
    expect(right.transform.opacity.keys.map((key) => [key.at, key.value])).toEqual([
      [0, 0.5],
      [1000, 1],
    ]);
    expect(idsOf(result.timeline, 'over')).toEqual(['e1', rightId, 'e2']);
    expect(result.label).toBe('Split ‘Text’ at 6.00 s');
  });

  it('splits gameplay and its sound together: two links, HUD numbers continue', () => {
    const result = ok(scenario(), split(['g1'], 10_000));
    const rightVideo = result.select![0]!;
    const left = clipOf(result.timeline, 'g1') as PlayfieldClip;
    const right = clipOf(result.timeline, rightVideo) as PlayfieldClip;
    expect([left.outPoint, right.inPoint, right.start, right.outPoint]).toEqual([
      11_000, 11_000, 10_000, 21_000,
    ]);
    expect(result.timeline.links).toHaveLength(4);
    const audioIds = idsOf(result.timeline, 'game');
    expect(audioIds).toHaveLength(3);
    const audio = clipOf(result.timeline, audioIds[1]!) as GameplayAudioClip & { part: 'play' };
    expect([audio.start, audio.inPoint, audio.outPoint]).toEqual([10_000, 11_000, 21_000]);
    const newLink = result.timeline.links.find((link) => link.clips.includes(rightVideo))!;
    expect(newLink.clips).toEqual([audioIds[1], rightVideo].sort());
    // The left halves keep the first link.
    expect(result.timeline.links.find((link) => link.id === 'link-g1')!.clips).toEqual([
      'g1',
      'pa1',
    ]);
  });

  it('splits a media element with its file position', () => {
    const result = ok(scenario(), split(['v1'], 34_000));
    const right = clipOf(result.timeline, result.select![0]!) as ElementClip;
    expect(right.media.inPoint).toBe(4000);
    const sound = clipOf(result.timeline, idsOf(result.timeline, 'voice')[1]!) as MediaAudioClip;
    expect(sound.inPoint).toBe(4000);
  });

  it('cuts the volume line and the fades of a sound', () => {
    const base = scenario();
    const m1 = base.audio[1]!.clips[0] as MediaAudioClip;
    m1.volume = [
      { id: 'p1', at: 1000, db: 0 },
      { id: 'p2', at: 5000, db: -10 },
    ];
    m1.fadeInMs = 500;
    m1.fadeOutMs = 500;
    const result = ok(base, split(['m1'], 34_000, true));
    const left = clipOf(result.timeline, 'm1') as MediaAudioClip;
    const right = idsOf(result.timeline, 'voice')[1]!;
    const second = clipOf(result.timeline, right) as MediaAudioClip;
    expect(left.volume.map((point) => [point.at, point.db])).toEqual([
      [1000, 0],
      [4000, -7.5],
    ]);
    expect(second.volume.map((point) => [point.at, point.db])).toEqual([
      [4000, -7.5],
      [5000, -10],
    ]);
    expect([left.fadeInMs, left.fadeOutMs, second.fadeInMs, second.fadeOutMs]).toEqual([
      500, 0, 0, 500,
    ]);
  });

  it('gives the link to the half that overlaps the partner more when the partner stays whole', () => {
    const early = ok(scenario(), split(['g1'], 6000, true)).timeline;
    const rightEarly = early.video[0]!.clips[1]!.id;
    expect(early.links.find((link) => link.clips.includes('pa1'))!.clips).toEqual(
      ['pa1', rightEarly].sort(),
    );
    const tie = ok(scenario(), split(['g1'], 10_000, true)).timeline;
    expect(tie.links.find((link) => link.clips.includes('pa1'))!.clips).toEqual(['g1', 'pa1']);
  });

  it('leaves a partner the cut does not cross whole, linked to the half it overlaps', () => {
    const base = scenario();
    (base.audio[1]!.clips[0] as MediaAudioClip).duration = 4000;
    const result = ok(base, split(['v1'], 36_000));
    expect(result.timeline.links.find((link) => link.clips.includes('m1'))!.clips).toEqual([
      'm1',
      'v1',
    ]);
    expect(idsOf(result.timeline, 'voice')).toEqual(['m1']);
  });

  it('splits a link of several clips in two: the left halves stay linked, the right ones are linked', () => {
    // `g1` (0–20 s), its sound and the text `e1` (5–8 s) are one link; a cut at 6 s crosses all three.
    const base = ok(scenario(), { op: 'link', clips: ['e1', 'g1'] }).timeline;
    const result = ok(base, split(['g1'], 6000));
    const rightG = result.select![0]!;
    const rightE = idsOf(result.timeline, 'over')[1]!;
    const rightA = idsOf(result.timeline, 'game')[1]!;
    expect(result.timeline.links.find((link) => link.id === 'link-g1')!.clips).toEqual([
      'e1',
      'g1',
      'pa1',
    ]);
    const right = result.timeline.links.find((link) => link.clips.includes(rightG))!;
    expect(right.id).not.toBe('link-g1');
    expect(right.clips).toEqual([rightA, rightE, rightG].sort());
  });

  it('keeps a whole clip of the link with the half that overlaps it more, and drops a half left alone', () => {
    // The cut crosses `e1` only (5–8 s); `v1` and `m1` are far away: a tie, so the left half keeps them.
    const base = ok(scenario(), { op: 'link', clips: ['e1', 'v1'] }).timeline;
    const result = ok(base, split(['e1'], 6000));
    const rightE = result.select![0]!;
    expect(result.timeline.links.find((link) => link.clips.includes('e1'))!.clips).toEqual([
      'e1',
      'm1',
      'v1',
    ]);
    expect(result.timeline.links.some((link) => link.clips.includes(rightE))).toBe(false);
  });

  it('splits only the listed clips that the cut crosses', () => {
    const result = ok(scenario(), split(['e1', 'e2'], 6000));
    expect(idsOf(result.timeline, 'over')).toHaveLength(3);
  });

  it('refuses when no listed clip is crossed, a part is too short, or the clip cannot be split', () => {
    expect(refused(scenario(), split(['e1'], 9000))).toContain(
      'Select a clip that the cut crosses',
    );
    expect(refused(scenario(), split(['g1'], 200))).toBe(
      '‘Playfield’ would leave a part shorter than 0.50 s',
    );
    expect(refused(scenario(), split(['card'], 40_500))).toContain('shorter than 1.00 s');
    const withFail = scenario();
    withFail.video[0]!.clips.push(fail('f1', 50_000));
    expect(refused(withFail, split(['f1'], 50_700))).toContain('cannot be split');
    expect(refused(locked(scenario(), 'over'), split(['e1'], 6000))).toBe('V2 is locked');
    expect(refused(locked(scenario(), 'game'), split(['g1'], 10_000))).toContain('A1 is locked');
  });

  it('splits an audio clip of the play: the partner video is split too', () => {
    const result = ok(scenario(), split(['pa2'], 30_000));
    expect(idsOf(result.timeline, 'main')).toHaveLength(4);
    expect(clipOf(result.timeline, 'pa2')!.kind).toBe('gameplayAudio');
  });
});

describe('close gap', () => {
  it('pulls the clips after a gap back', () => {
    const result = ok(scenario(), { op: 'closeGap', track: 'over', at: 10_000 });
    expect(clipOf(result.timeline, 'e2')!.start).toBe(8000);
    expect(result.label).toBe('Close gap (4.00 s) on V2');
  });

  it('closes the gap before the first clip', () => {
    const result = ok(scenario(), { op: 'closeGap', track: 'over', at: 1000 });
    expect([clipOf(result.timeline, 'e1')!.start, clipOf(result.timeline, 'e2')!.start]).toEqual([
      0, 7000,
    ]);
  });

  it('refuses inside a clip, after the last clip, on a locked track, and unknown tracks', () => {
    expect(refused(scenario(), { op: 'closeGap', track: 'over', at: 6000 })).toContain('no gap');
    expect(refused(scenario(), { op: 'closeGap', track: 'over', at: 20_000 })).toContain('no gap');
    expect(refused(locked(scenario(), 'over'), { op: 'closeGap', track: 'over', at: 10_000 })).toBe(
      'V2 is locked',
    );
    expect(refused(scenario(), { op: 'closeGap', track: 'nope', at: 10_000 })).toContain(
      'no track',
    );
  });
});
