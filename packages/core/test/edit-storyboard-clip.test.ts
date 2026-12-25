// The storyboard clip: its checks, its layer in the frame plan, how the edits treat it, where
// Media puts it, and that every clip keeps its own dim and frame.
import { onePlay } from '../src/edit/plays.ts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { buildEditTimeline, DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import type { EditTimeline, StoryboardClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { MAX_SOURCE_MS } from '../src/edit/limits.ts';
import { storyboardClip } from '../src/edit/media-clips.ts';
import type { ProjectMediaParams } from '../src/edit/project-media.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { background, FACTS, facts, gameplay, timeline, videoTrack } from './edit-fixtures.ts';
import { input, layersAt, ofKind } from './edit-plan-fixtures.ts';
import { CTX, clipOf, ok, problemOf, refused } from './edit-ops-fixtures.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';

const PARAMS: ProjectMediaParams = {
  cards: builtinSceneChoices(),
  rules: LONG_INTRO_RULES,
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};
const WITH_STORYBOARD = {
  ...CTX,
  facts: onePlay(facts({}, { storyboard: { back: true, front: false, samples: [] } })),
};

function storyboard(id: string, start: number, duration: number, inPoint = 0): StoryboardClip {
  return { id, ...storyboardClip(start, duration, inPoint, 0.5) } as StoryboardClip;
}

function project(): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: LONG_INTRO_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: FACTS,
  });
}

describe('the storyboard clip', () => {
  it('passes the checks and fails them with a bad frame, dim or length', () => {
    const base = timeline({ video: [videoTrack('s', [storyboard('a', 0, 5000)])] });
    expect(problemOf(base)).toBeNull();
    const clip = (change: Partial<StoryboardClip>) =>
      timeline({ video: [videoTrack('s', [{ ...storyboard('a', 0, 5000), ...change }])] });
    expect(problemOf(clip({ frame: '5:4' as never }))).not.toBeNull();
    expect(problemOf(clip({ dim: 1.5 }))).not.toBeNull();
    expect(problemOf(clip({ duration: 0 }))).not.toBeNull();
  });

  it('is a layer of the plan at the beatmap time of the clip, at the clock rate', () => {
    const value = timeline({ video: [videoTrack('s', [storyboard('a', 1000, 5000, 20_000)])] });
    const [layer] = ofKind(layersAt(input(value), 3000), 'storyboard');
    expect(layer).toMatchObject({ kind: 'storyboard', clipId: 'a', time: 22_000, dim: 0.5 });
  });

  it('is split and trimmed with its in-point following', () => {
    const value = timeline({ video: [videoTrack('s', [storyboard('a', 1000, 6000, 10_000)])] });
    const split = ok(value, { op: 'split', clips: ['a'], at: 3000, alone: false }).timeline;
    const rights = split.video[0]!.clips.filter((c) => c.id !== 'a') as StoryboardClip[];
    expect(rights).toHaveLength(1);
    expect(rights[0]).toMatchObject({ start: 3000, duration: 4000, inPoint: 12_000 });
    const trimmed = ok(value, { op: 'trim', clips: ['a'], edge: 'start', to: 2000, alone: false });
    expect(clipOf(trimmed.timeline, 'a')).toMatchObject({
      start: 2000,
      duration: 5000,
      inPoint: 11_000,
    });
  });

  it('refuses a start trim that takes its in-point past the source bound', () => {
    const value = timeline({
      video: [videoTrack('s', [storyboard('a', 10_000, 5000, -MAX_SOURCE_MS + 1000)])],
    });
    expect(
      refused(value, { op: 'trim', clips: ['a'], edge: 'start', to: 5000, alone: false }),
    ).toContain('cannot start earlier');
    ok(value, { op: 'trim', clips: ['a'], edge: 'start', to: 9500, alone: false });
  });

  it('refuses a blur and takes a dim and a frame', () => {
    const value = timeline({ video: [videoTrack('s', [storyboard('a', 0, 5000)])] });
    expect(
      refused(value, { op: 'setClip', clip: 'a', patch: { blur: 3 }, alone: false }),
    ).toContain('background');
    const done = ok(value, {
      op: 'setClip',
      clip: 'a',
      patch: { dim: 0.2, frame: '16:9' },
      alone: false,
    });
    expect(clipOf(done.timeline, 'a')).toMatchObject({ dim: 0.2, frame: '16:9' });
  });

  it('keeps its own dim and frame when another storyboard clip changes', () => {
    const value = timeline({
      video: [videoTrack('s', [storyboard('a', 0, 5000), storyboard('b', 5000, 5000)])],
    });
    const done = ok(value, {
      op: 'setClip',
      clip: 'a',
      patch: { dim: 0.9, frame: '4:3' },
      alone: false,
    });
    expect(clipOf(done.timeline, 'b')).toMatchObject({ dim: 0.5, frame: 'beatmap' });
    expect(clipOf(done.timeline, 'a')).toMatchObject({ dim: 0.9, frame: '4:3' });
  });
});

describe('placing the storyboard from Media', () => {
  const place = (value: EditTimeline, context = WITH_STORYBOARD) =>
    ok(
      value,
      {
        op: 'placeMedia',
        item: { kind: 'project', item: 'storyboard' },
        at: 10_000,
        track: null,
        params: PARAMS,
      },
      context,
    );

  it('puts it on a track of its own above the background and under the playfield', () => {
    const value = place(project()).timeline;
    const ids = value.video.map((track) => track.id);
    const own = value.video.findIndex((track) => track.clips.some((c) => c.kind === 'storyboard'));
    expect(own).toBeGreaterThan(ids.indexOf('background'));
    expect(own).toBeLessThan(ids.indexOf('playfield'));
    const clip = value.video[own]!.clips[0] as StoryboardClip;
    expect(clip).toMatchObject({
      start: 10_000,
      dim: DEFAULT_BACKGROUNDS.gameplay.dim,
      frame: 'beatmap',
    });
    expect(clip.inPoint).toBe(value.playExtent.start);
  });

  it('lasts as long as the background, the failure effect included, for a failed play', () => {
    const failed = {
      ...CTX,
      facts: onePlay(
        facts({ failTime: 30_000 }, { storyboard: { back: true, front: false, samples: [] } }),
      ),
    };
    const placed = (item: 'storyboard' | 'background') =>
      ok(
        project(),
        {
          op: 'placeMedia',
          item: { kind: 'project', item },
          at: 10_000,
          track: null,
          params: PARAMS,
        },
        failed,
      ).timeline.video.flatMap((track) => track.clips);
    const shown = placed('storyboard').find((c) => c.kind === 'storyboard') as StoryboardClip;
    const under = placed('background')
      .filter((c) => c.kind === 'background')
      .at(-1)!;
    expect(shown.duration).toBe((under as { duration: number }).duration);
    expect(shown.duration).toBeGreaterThan(30_000 - FACTS.play.start);
  });

  it('starts at the play and the dim shown where it is put', () => {
    const base = project();
    const clips = base.video.flatMap((track) => track.clips);
    const play = clips.find((c) => c.kind === 'playfield')!;
    const ground = clips.find(
      (c) =>
        c.kind === 'background' &&
        c.start <= play.start + 5000 &&
        play.start + 5000 < c.start + (c as { duration: number }).duration,
    )!;
    // A darker background and a play cut to start 3 s into the replay.
    const darker = ok(base, {
      op: 'setClip',
      clip: ground.id,
      patch: { dim: 0.9 },
      alone: false,
    }).timeline;
    const cut = ok(darker, {
      op: 'trim',
      clips: [play.id],
      edge: 'start',
      to: play.start + 3000,
      alone: true,
    }).timeline;
    const at = play.start + 5000;
    const placed = ok(
      cut,
      {
        op: 'placeMedia',
        item: { kind: 'project', item: 'storyboard' },
        at,
        track: null,
        params: PARAMS,
      },
      WITH_STORYBOARD,
    ).timeline;
    const clip = placed.video
      .flatMap((track) => track.clips)
      .find((c) => c.kind === 'storyboard') as StoryboardClip;
    expect(clip.dim).toBe(0.9);
    expect(clip.inPoint).toBeCloseTo(
      (play as { inPoint: number }).inPoint + 5000 * base.clockRate,
      9,
    );
    const [layer] = ofKind(layersAt(input(placed), at + 1000), 'storyboard');
    const [shown] = ofKind(layersAt(input(placed), at + 1000), 'play');
    expect(layer!.time).toBeCloseTo(shown!.time, 9);
  });

  it('takes the dim of the topmost background under the play where it is put', () => {
    const value = timeline({
      video: [
        videoTrack('low', [background('bl', 0, 60_000, { dim: 0.2 })]),
        videoTrack('high', [background('bh', 0, 60_000, { dim: 0.4 })]),
        videoTrack('off', [background('bo', 0, 60_000, { dim: 0.6 })], { disabled: true }),
        videoTrack('play', [gameplay('p', 1000, 4000, 50_000)]),
        videoTrack('over', [background('bv', 0, 60_000, { dim: 0.95 })]),
      ],
    });
    const placed = ok(
      value,
      {
        op: 'placeMedia',
        item: { kind: 'project', item: 'storyboard' },
        at: 3000,
        track: null,
        params: PARAMS,
      },
      WITH_STORYBOARD,
    ).timeline;
    const clip = placed.video
      .flatMap((track) => track.clips)
      .find((c) => c.kind === 'storyboard') as StoryboardClip;
    expect(clip.dim).toBe(0.4);
    expect(clip.inPoint).toBe(6000);
  });

  it('keeps the playfield above it when the playfield track is made again', () => {
    const value = place(project()).timeline;
    expect(value.video.at(-1)!.id).not.toBe('background');
  });

  it('is not offered for a beatmap without a storyboard', () => {
    const reason = refused(
      project(),
      {
        op: 'placeMedia',
        item: { kind: 'project', item: 'storyboard' },
        at: 0,
        track: null,
        params: PARAMS,
      },
      CTX,
    );
    expect(reason.length).toBeGreaterThan(0);
  });
});

describe('the storyboard clip when the play is fitted again', () => {
  /** A time line with a storyboard that starts `lead` ms before the play, at the play's time. */
  function withStoryboard(lead: number): EditTimeline {
    const value = project();
    const play = value.video.flatMap((t) => t.clips).find((c) => c.kind === 'playfield')!;
    const inPoint = (play as { inPoint: number }).inPoint;
    value.video.splice(
      1,
      0,
      videoTrack('sb', [storyboard('sb', play.start - lead, 62_000, inPoint - lead)]),
    );
    return value;
  }

  /** The play's and the storyboard's beatmap time at `at` (video ms). */
  function times(value: EditTimeline, at: number): { play: number; storyboard: number } {
    const layers = layersAt(input(value), at);
    const play = ofKind(layers, 'play')[0] as { time: number };
    const shown = ofKind(layers, 'storyboard')[0] as { time: number };
    return { play: play.time, storyboard: shown.time };
  }

  for (const [name, change] of [
    ['a later start of the play', { start: 5000 }],
    ['a new rate', { clockRate: 1.5 }],
    ['a later start and a new rate', { start: 5000, clockRate: 1.5 }],
  ] as const) {
    for (const lead of [0, 2000]) {
      it(`shows the play's time beside the play after ${name} (starting ${lead} ms before it)`, () => {
        const fitted = fitTimelineToPlay(withStoryboard(lead), onePlay(facts(change)));
        for (const at of [12_000, 20_000, 30_000]) {
          const { play, storyboard: shown } = times(fitted, at);
          expect(shown).toBeCloseTo(play, 6);
        }
      });
    }
  }
});
