import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip, MediaAudioClip } from '../src/edit/edit-timeline.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { clipEnd } from '../src/edit/clips.ts';
import { FAIL_CLIP_LIMITS, MAX_VIDEO_MS } from '../src/edit/limits.ts';
import { clipsPushedByTrim } from '../src/edit/ops/trim-plan.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { audioTrack, element, fail, media, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, CTX, ok, refused, scenario } from './edit-ops-fixtures.ts';

type Edge = 'start' | 'end';

const together = (clips: string[], edge: Edge, to: number): TimelineEdit => ({
  op: 'trimTogether',
  clips,
  edge,
  to,
});

/** An edit that must succeed, with why it stopped short. */
function trimmed(base: EditTimeline, clips: string[], edge: Edge, to: number) {
  const result = applyEdit(base, together(clips, edge, to), CTX);
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  const checked = ok(base, together(clips, edge, to));
  return { ...checked, stopped: result.stopped };
}

/** `[start, end]` of a clip, ms. */
function span(line: EditTimeline, id: string): [number, number] {
  const clip = clipOf(line, id)!;
  return [clip.start, clipEnd(clip, line.clockRate)];
}

function locked(line: EditTimeline, trackId: string): EditTimeline {
  const copy = structuredClone(line);
  [...copy.video, ...copy.audio].find((track) => track.id === trackId)!.locked = true;
  return copy;
}

/** Text clips on tracks of their own, or one track each for the lists given. */
function lines(tracks: Record<string, [string, number, number][]>): EditTimeline {
  return timeline({
    video: Object.entries(tracks).map(([id, clips]) =>
      videoTrack(
        `on-${id}`,
        clips.map(([clip, start, end]) => element(clip, 'text', start, end - start)),
      ),
    ),
    audio: [],
    links: [],
  });
}

const linked = (line: EditTimeline, ...links: string[][]): EditTimeline => ({
  ...line,
  links: links.map((clips, n) => ({
    id: `link-${n}`,
    clips: [...clips].sort(),
    fadesLinked: true,
  })),
});

describe('trimming the edge of several clips', () => {
  it('moves every end by the same length, whatever the lengths and starts', () => {
    const result = trimmed(scenario(), ['e1', 'v1'], 'end', 7000);
    expect(span(result.timeline, 'e1')).toEqual([5000, 7000]);
    expect(span(result.timeline, 'v1')).toEqual([30_000, 37_000]);
    // The sound linked to the video and level with it follows.
    expect(span(result.timeline, 'm1')).toEqual([30_000, 37_000]);
    expect(span(result.timeline, 'e2')).toEqual([12_000, 14_000]);
    expect(result.label).toBe('Trim 2 clips');
    expect(result.select).toEqual(['e1', 'v1']);
    expect(result.stopped).toBeUndefined();
  });

  it('moves every start by the same length, with the content and the keyframes', () => {
    const base = scenario();
    const e1 = base.video[1]!.clips[0] as ElementClip;
    e1.transform.opacity = {
      value: 1,
      keys: [
        { id: 'k1', at: 2000, value: 0, curve: [0, 0, 1, 1] },
        { id: 'k2', at: 2500, value: 1, curve: [0, 0, 1, 1] },
      ],
    };
    const result = trimmed(base, ['e1', 'v1'], 'start', 6000);
    expect(span(result.timeline, 'e1')).toEqual([6000, 8000]);
    expect(span(result.timeline, 'v1')).toEqual([31_000, 38_000]);
    expect((clipOf(result.timeline, 'v1') as ElementClip).media.inPoint).toBe(1000);
    expect((clipOf(result.timeline, 'm1') as MediaAudioClip).inPoint).toBe(1000);
    expect(
      (clipOf(result.timeline, 'e1') as ElementClip).transform.opacity.keys.map((key) => key.at),
    ).toEqual([1000, 1500]);
  });

  it('keeps each clip’s fades inside its new length', () => {
    const base = scenario();
    Object.assign(base.audio[1]!.clips[0]!, { fadeInMs: 3000, fadeOutMs: 3000 });
    const result = trimmed(base, ['e1', 'm1'], 'end', 6000);
    const sound = clipOf(result.timeline, 'm1')!;
    expect(sound.fadeInMs + sound.fadeOutMs).toBeLessThanOrEqual(6000);
  });

  it('leaves a linked clip that is not level, and follows one that is', () => {
    const base = linked(lines({ a: [['a', 0, 3000]], b: [['b', 0, 2000]], c: [['c', 0, 3000]] }), [
      'a',
      'b',
      'c',
    ]);
    const other = lines({ d: [['d', 10_000, 12_000]] });
    base.video.push(other.video[0]!);
    const result = trimmed(base, ['a', 'd'], 'end', 2500);
    expect(span(result.timeline, 'b')).toEqual([0, 2000]);
    expect(span(result.timeline, 'c')).toEqual([0, 2500]);
    expect(span(result.timeline, 'd')).toEqual([10_000, 11_500]);
  });

  it('refuses when nothing is asked for', () => {
    expect(refused(scenario(), together(['e1', 'v1'], 'end', 8000))).toBe('Nothing to trim');
  });
});

describe('trimming several clips outward into clips that touch', () => {
  it('pushes the later clips of each track, with their links, by the same length', () => {
    const base = linked(
      lines({
        a: [
          ['a', 0, 2000],
          ['a2', 2000, 3000],
          ['a3', 5000, 6000],
        ],
        b: [
          ['b', 500, 2500],
          ['b2', 2500, 3500],
        ],
        c: [['c3', 5000, 6000]],
      }),
      ['a3', 'c3'],
    );
    const result = trimmed(base, ['a', 'b'], 'end', 3000);
    expect(span(result.timeline, 'a')).toEqual([0, 3000]);
    expect(span(result.timeline, 'a2')).toEqual([3000, 4000]);
    expect(span(result.timeline, 'a3')).toEqual([6000, 7000]);
    expect(span(result.timeline, 'c3')).toEqual([6000, 7000]);
    expect(span(result.timeline, 'b')).toEqual([500, 3500]);
    expect(span(result.timeline, 'b2')).toEqual([3500, 4500]);
    expect(result.label).toBe('Extend 2 clips (pushes 1.00 s)');
  });

  it('makes two selected clips that touch each longer by the length', () => {
    const base = lines({
      a: [
        ['a', 0, 2000],
        ['b', 2000, 3000],
        ['c', 3000, 4000],
      ],
    });
    const result = trimmed(base, ['a', 'b'], 'end', 2500);
    expect(span(result.timeline, 'a')).toEqual([0, 2500]);
    expect(span(result.timeline, 'b')).toEqual([2500, 4000]);
    expect(span(result.timeline, 'c')).toEqual([4000, 5000]);
    expect(result.label).toBe('Extend 2 clips (pushes 1.00 s)');
  });

  it('keeps the start of a clip pulled into the one before it, and pushes what follows', () => {
    const base = lines({
      a: [
        ['first', 0, 2000],
        ['a', 2000, 3000],
        ['next', 3000, 4000],
      ],
      b: [['b', 5000, 6000]],
    });
    const result = trimmed(base, ['a', 'b'], 'start', 1500);
    expect(span(result.timeline, 'first')).toEqual([0, 2000]);
    expect(span(result.timeline, 'a')).toEqual([2000, 3500]);
    expect(span(result.timeline, 'next')).toEqual([3500, 4500]);
    // Nothing touches b: its start goes left.
    expect(span(result.timeline, 'b')).toEqual([4500, 6000]);
  });

  it('keeps the linked, level clips of a pushing clip level with it, with their content', () => {
    // v2 touches the clip before it on its own track; its sound does not.
    const base = timeline({
      video: [
        videoTrack('cam', [element('v0', 'video', 0, 2000), element('v1', 'video', 2000, 2000)]),
        videoTrack('over', [element('x', 'text', 8000, 1000)]),
      ],
      audio: [audioTrack('voice', [media('m1', 2000, 2000, { inPoint: 1000 })])],
      links: [{ id: 'link-v', clips: ['m1', 'v1'], fadesLinked: true }],
    });
    (base.video[0]!.clips[1] as ElementClip).media.inPoint = 1000;
    const result = trimmed(base, ['m1', 'v1', 'x'], 'start', 1500);
    expect(span(result.timeline, 'v1')).toEqual([2000, 4500]);
    expect(span(result.timeline, 'm1')).toEqual([2000, 4500]);
    expect((clipOf(result.timeline, 'm1') as MediaAudioClip).inPoint).toBe(500);
  });

  it('keeps the start of a linked clip that is not level when one of its link keeps its', () => {
    // v touches the clip before it; its sound starts earlier and ends later.
    const base = timeline({
      video: [
        videoTrack('cam', [element('v0', 'text', 0, 2000), element('v', 'text', 2000, 2000)]),
        videoTrack('over', [element('x', 'text', 8000, 1000)]),
      ],
      audio: [audioTrack('voice', [media('m', 1800, 2400, { inPoint: 1000 })])],
      links: [{ id: 'link-v', clips: ['m', 'v'], fadesLinked: true }],
    });
    (base.video[0]!.clips[1] as ElementClip).media.inPoint = 1000;
    const result = trimmed(base, ['v', 'm', 'x'], 'start', 1500);
    expect(span(result.timeline, 'v')).toEqual([2000, 4500]);
    expect(span(result.timeline, 'm')).toEqual([1800, 4700]);
    expect((clipOf(result.timeline, 'v') as ElementClip).media.inPoint).toBe(500);
    expect((clipOf(result.timeline, 'm') as MediaAudioClip).inPoint).toBe(500);
  });

  it('lengthens at the front a linked clip that is before the one that keeps its start', () => {
    const base = linked(
      lines({
        a: [
          ['a', 1000, 2000],
          ['b', 2000, 3000],
        ],
      }),
      ['a', 'b'],
    );
    const result = trimmed(base, ['a', 'b'], 'start', 500);
    expect(span(result.timeline, 'a')).toEqual([500, 2000]);
    expect(span(result.timeline, 'b')).toEqual([2000, 3500]);
  });

  it('pushes no clip of a track that nothing pushed there is against', () => {
    // c moves by its link; b, seven seconds on, only grows.
    const base = linked(
      lines({
        a: [
          ['a', 0, 2000],
          ['a2', 2000, 3000],
        ],
        other: [
          ['c', 2000, 3000],
          ['b', 10_000, 11_000],
          ['b2', 11_000, 12_000],
        ],
      }),
      ['a2', 'c'],
    );
    const result = trimmed(base, ['a', 'b'], 'end', 2500);
    expect(span(result.timeline, 'c')).toEqual([2500, 3500]);
    expect(span(result.timeline, 'b')).toEqual([10_000, 11_500]);
    expect(span(result.timeline, 'b2')).toEqual([11_500, 12_500]);
  });

  it('pushes the clip that one moved by its link is against', () => {
    // d moves with e, which q pushes; p, right after d, has to make way.
    const base = linked(
      lines({
        a: [
          ['d', 0, 2000],
          ['p', 2000, 3000],
        ],
        b: [
          ['q0', 0, 1000],
          ['q', 1000, 2000],
          ['e', 2000, 3000],
        ],
      }),
      ['d', 'e'],
    );
    const result = trimmed(base, ['q', 'p'], 'start', 500);
    expect(span(result.timeline, 'd')).toEqual([500, 2500]);
    expect(span(result.timeline, 'p')).toEqual([2500, 4000]);
    expect(span(result.timeline, 'e')).toEqual([2500, 3500]);
    expect(span(result.timeline, 'q')).toEqual([1000, 2500]);
  });

  it('moves no clip twice, however many links lead to it', () => {
    // a2 is pushed along its own track, and by its link to b2, which is pushed along b.
    const base = linked(
      lines({
        a: [
          ['a', 0, 2000],
          ['a2', 2000, 3000],
        ],
        b: [
          ['b', 0, 2000],
          ['b2', 2000, 3000],
        ],
        c: [['c2', 2000, 3000]],
      }),
      ['a2', 'b2', 'c2'],
    );
    const result = trimmed(base, ['a', 'b'], 'end', 3000);
    for (const id of ['a2', 'b2', 'c2']) expect(span(result.timeline, id)).toEqual([3000, 4000]);
  });

  it('pushes the clips of one link by what is before each on its track', () => {
    const base = linked(
      lines({
        a: [
          ['a', 0, 2000],
          ['b', 2000, 3000],
          ['c', 3000, 4000],
        ],
      }),
      ['a', 'b', 'c'],
    );
    const result = trimmed(base, ['a', 'b'], 'end', 2500);
    expect(span(result.timeline, 'a')).toEqual([0, 2500]);
    expect(span(result.timeline, 'c')).toEqual([4000, 5000]);
  });

  it('moves linked clips as far as the one of them pushed furthest', () => {
    // Along a, c is pushed by two lengths; along b, its linked clip by one.
    const base = linked(
      lines({
        a: [
          ['a', 0, 1000],
          ['a2', 1000, 2000],
          ['c', 2000, 3000],
        ],
        b: [
          ['b', 0, 2000],
          ['pc', 2000, 3000],
          ['after', 3000, 4000],
        ],
      }),
      ['c', 'pc'],
    );
    const result = trimmed(base, ['a', 'a2', 'b'], 'end', 1500);
    expect(span(result.timeline, 'c')).toEqual([3000, 4000]);
    expect(span(result.timeline, 'pc')).toEqual([3000, 4000]);
    expect(span(result.timeline, 'after')).toEqual([4000, 5000]);
    expect(result.label).toBe('Extend 3 clips (pushes 1.00 s)');
  });

  it('refuses links that lead in a circle', () => {
    const base = linked(
      lines({
        a: [
          ['a', 0, 1000],
          ['a2', 1000, 2000],
        ],
        b: [
          ['b', 0, 1000],
          ['b2', 1000, 2000],
        ],
      }),
      ['a', 'b2'],
      ['b', 'a2'],
    );
    expect(refused(base, together(['a', 'b'], 'end', 1500))).toContain(
      'linked to a clip that moves by a different amount; unlink it first',
    );
  });

  it('refuses when a linked clip it pushes is on a locked track or runs into a clip', () => {
    const base = linked(
      lines({
        a: [
          ['a', 0, 2000],
          ['a2', 2000, 3000],
        ],
        b: [
          ['b2', 2000, 3000],
          ['wall', 3000, 4000],
        ],
        c: [['c', 6000, 7000]],
      }),
      ['a2', 'b2'],
    );
    expect(refused(locked(base, 'on-b'), together(['a', 'c'], 'end', 3000))).toContain(
      'linked to a moving clip, but V2 is locked',
    );
    expect(refused(base, together(['a', 'c'], 'end', 3000))).toContain(
      '(linked, on V2) would run into',
    );
  });

  it('gives the clips it would push, for the snapping', () => {
    const base = linked(
      lines({
        a: [
          ['a', 0, 2000],
          ['a2', 2000, 3000],
        ],
        b: [['b2', 2000, 3000]],
        c: [['c', 6000, 7000]],
      }),
      ['a2', 'b2'],
    );
    expect([...clipsPushedByTrim(base, ['a', 'c'], 'end')].sort()).toEqual(['a2', 'b2']);
    expect(clipsPushedByTrim(base, ['a', 'c'], 'start').size).toBe(0);
  });
});

describe('where a trim of several clips stops', () => {
  /** A trim far past the limit goes to the same place as one asked for exactly. */
  function stops(
    base: EditTimeline,
    clips: string[],
    edge: Edge,
    to: number,
    far: number,
    reason: string,
  ): void {
    const past = trimmed(base, clips, edge, far);
    expect(past.stopped).toContain(reason);
    expect(past.timeline).toEqual(trimmed(base, clips, edge, to).timeline);
  }

  it('stops at the shortest length', () => {
    // e2 is 2 s long: the shortest clip is 0.1 s.
    stops(scenario(), ['e1', 'e2'], 'end', 6100, 0, '‘Text’ would be shorter than 0.10 s');
    const result = trimmed(scenario(), ['e1', 'e2'], 'end', 0);
    expect(span(result.timeline, 'e1')).toEqual([5000, 6100]);
    expect(span(result.timeline, 'e2')).toEqual([12_000, 12_100]);
    expect(result.label).toBe('Trim 2 clips');
  });

  it('stops at the longest length', () => {
    const base = scenario();
    base.video[0]!.clips.push(fail('f1', 50_000));
    const atLimit = 8000 + FAIL_CLIP_LIMITS.max - 1500;
    stops(base, ['e1', 'f1'], 'end', atLimit, 60_000, 'would be longer than');
    const result = trimmed(base, ['e1', 'f1'], 'end', 60_000);
    expect(span(result.timeline, 'f1')).toEqual([50_000, 50_000 + FAIL_CLIP_LIMITS.max]);
  });

  it('stops at the start of a file, of the replay and of the video', () => {
    // v1 starts at its file's beginning: nothing to show before.
    expect(refused(scenario(), together(['e1', 'v1'], 'start', 4000))).toContain(
      'cannot start earlier: its file begins there',
    );
    const file = scenario();
    (file.video[2]!.clips[0] as ElementClip).media.inPoint = 500;
    (file.audio[1]!.clips[0] as MediaAudioClip).inPoint = 500;
    stops(file, ['e1', 'v1'], 'start', 4500, 0, 'its file begins there');

    // The gameplay's content begins 1 s into the replay.
    const replay = scenario();
    replay.video[0]!.clips.splice(0, 1);
    replay.audio[0]!.clips.splice(0, 1);
    replay.links.splice(0, 1);
    replay.playExtent = { start: 19_000, end: 61_000 };
    stops(replay, ['g2', 'e2'], 'start', 18_000, 0, 'the replay begins there');

    const first = lines({ a: [['a', 300, 1000]], b: [['b', 5000, 6000]] });
    stops(first, ['b', 'a'], 'start', 4700, 0, 'before the beginning of the video');
  });

  it('refuses the start of a failure effect', () => {
    const base = scenario();
    base.video[0]!.clips.push(fail('f1', 50_000));
    expect(refused(base, together(['e1', 'f1'], 'start', 5500))).toContain(
      'starts where the failure does',
    );
    expect(ok(base, together(['e1', 'f1'], 'end', 7000)).timeline).toBeDefined();
  });

  it('stops where a clip meets its neighbour, without pushing it', () => {
    const base = lines({
      a: [
        ['a', 0, 1000],
        ['next', 1500, 2500],
      ],
      b: [['b', 0, 1000]],
    });
    stops(base, ['b', 'a'], 'end', 1500, 9000, '‘Text’ would run into ‘Text’');
    const result = trimmed(base, ['b', 'a'], 'end', 9000);
    expect(span(result.timeline, 'b')).toEqual([0, 1500]);
    expect(span(result.timeline, 'next')).toEqual([1500, 2500]);
  });

  it('stops exactly against a neighbour that is off the frame grid', () => {
    const base = lines({
      a: [
        ['a', 0, 1000],
        ['next', 1513, 2500],
      ],
      b: [['b', 0, 1000]],
    });
    const result = trimmed(base, ['b', 'a'], 'end', 9000);
    expect(span(result.timeline, 'a')).toEqual([0, 1513]);
    expect(span(result.timeline, 'b')).toEqual([0, 1513]);
  });

  it('stops just before a neighbour that a clip comes at twice as fast', () => {
    // The sound of b moves with it and grows, towards a clip that stays.
    const base = timeline({
      video: [videoTrack('cam', [element('a', 'text', 0, 1000), element('b', 'text', 1000, 1000)])],
      audio: [audioTrack('voice', [media('pb', 1000, 1000), media('wall', 3010, 1000)])],
      links: [{ id: 'link-b', clips: ['b', 'pb'], fadesLinked: true }],
    });
    const result = trimmed(base, ['a', 'b'], 'end', 9000);
    expect(span(result.timeline, 'pb')).toEqual([1500, 3000]);
    expect(span(result.timeline, 'b')).toEqual([1500, 3000]);
    expect(span(result.timeline, 'wall')).toEqual([3010, 4010]);
    expect(result.stopped).toContain('would run into');
  });

  it('stops where the video ends', () => {
    const base = lines({
      a: [
        ['a', 0, 1000],
        ['end', 1000, MAX_VIDEO_MS - 500],
      ],
      b: [['b', 0, 1000]],
    });
    const result = trimmed(base, ['a', 'b'], 'end', 9000);
    expect(result.stopped).toContain('would end past the longest video');
    expect(span(result.timeline, 'b')).toEqual([0, 1500]);
    expect(span(result.timeline, 'end')[1]).toBe(MAX_VIDEO_MS);
  });

  it('refuses a locked track of a selected clip and of one that follows', () => {
    expect(refused(locked(scenario(), 'over'), together(['v1', 'e1'], 'end', 37_000))).toBe(
      'V2 is locked',
    );
    expect(refused(locked(scenario(), 'voice'), together(['v1', 'e1'], 'end', 37_000))).toContain(
      'linked to a moving clip, but A2 is locked',
    );
  });
});
