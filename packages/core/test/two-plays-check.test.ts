import { describe, expect, it } from 'vitest';
import { sampleReplayJob } from '../../../test-support/export-job.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { firstProblem } from '../src/field-checks.ts';
import { parseExportJob } from '../src/index.ts';
import { checkLayoutPresetTracks } from '../src/layout-presets/check-layout-preset-tracks.ts';
import {
  audioTrack,
  background,
  CLIP_FILE,
  element,
  fail,
  gameplay,
  media,
  playAudio,
  scene,
  song,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import type { Damaged } from './edit-fixtures.ts';
import { failAudio } from './edit-audio-fixtures.ts';
import { ofSecond, second, sideBySide } from './two-plays-fixtures.ts';

function valid(): EditTimeline {
  return timeline({
    others: second(5000, 40_000),
    video: [
      videoTrack('back', [background('b1', 0, 5000)]),
      videoTrack('main', [gameplay('g1', 0, 1000, 11_000)]),
      videoTrack('beside', [
        ofSecond(gameplay('g2', 4000, 5000, 11_000)),
        ofSecond(fail('f2', 11_000)),
      ]),
      videoTrack('hud', [
        element('e1', 'score', 0, 4000, { replay: { inPoint: 1000 } }),
        ofSecond(element('e2', 'score', 4000, 4000, { replay: { inPoint: 5000 } })),
      ]),
      videoTrack('cards', [scene('card', 11_500, 5000, { scene: 'results' })]),
    ],
    audio: [
      audioTrack('sound', [playAudio('s1', 0, 1000, 11_000)]),
      audioTrack('sound-2', [
        ofSecond(playAudio('s2', 4000, 5000, 11_000)),
        ofSecond(failAudio('fs2', 11_000, 1500)),
      ]),
      audioTrack('music', [song('m1', 12_000, 0, 4000)]),
      audioTrack('voice', [media('v1', 0, 4000)]),
    ],
  });
}

const problem = (value: unknown): string | null =>
  editTimelineProblem(value, { looks: 'stored', assets: [CLIP_FILE], severalPlays: true });

function problemOfDamaged(damage: (value: Damaged) => void): string | null {
  const value = structuredClone(valid()) as Damaged;
  damage(value);
  return problem(value);
}

describe('the check of a time line with two plays', () => {
  it('takes a second play and the clips that read it', () => {
    expect(problem(valid())).toBeNull();
  });

  it('refuses a list of other plays that is empty, too long or not theirs', () => {
    const others = 'timeline.others';
    expect(problemOfDamaged((value) => (value.others = []))).toMatch(`${others} must be left out`);
    const [entry] = second(1000, 2000);
    expect(problemOfDamaged((value) => (value.others = [entry, entry]))).toContain(others);
    for (const play of [1, 3, '2', null]) {
      expect(problemOfDamaged((value) => (value.others[0].play = play))).toBe(
        `${others}[0].play must be one of 2`,
      );
    }
    expect(
      problemOfDamaged((value) => (value.others[0].replay = { kind: 'auto', md5: 'a'.repeat(32) })),
    ).toBe(`${others}[0].replay.kind must be replay`);
    expect(problemOfDamaged((value) => (value.others[0].replay = { kind: 'replay' }))).toContain(
      `${others}[0].replay`,
    );
    expect(problemOfDamaged((value) => (value.others[0].replay.hash = 'B'.repeat(32)))).toContain(
      `${others}[0].replay.hash`,
    );
    expect(problemOfDamaged((value) => (value.others[0].playExtent.end = 5100))).toContain(
      `${others}[0].playExtent.end`,
    );
    expect(problemOfDamaged((value) => (value.others[0].name = 'x'))).toContain(`${others}[0]`);
  });

  it('refuses a clip that names the first play, or one the time line does not have', () => {
    for (const play of [1, 3, null]) {
      for (const [list, track] of [
        ['video', 1],
        ['video', 2],
        ['video', 3],
        ['audio', 0],
        ['audio', 1],
      ] as const) {
        expect(
          problemOfDamaged((value) => (value[list][track].clips.at(-1).play = play)),
          `${list} ${track} ${play}`,
        ).toMatch(/\.play must be one of 2$/);
      }
    }
    expect(problemOfDamaged((value) => delete value.others)).toMatch(
      /^timeline\.video\[2\]\.clips\[0\] must be an object with the fields/,
    );
  });

  it('counts the playbacks of each play by themselves', () => {
    const beside = (index: number) =>
      videoTrack(`more-${index}`, [
        element(`more-clip-${index}`, 'combo', 5000, 1000, { replay: { inPoint: 20_000 + index } }),
      ]);
    const value = valid();
    value.video.push(beside(1), beside(2));
    // The first play is at 6 s, as the second is, and each of the two more is a playback too.
    expect(problem(value)).toBeNull();
    value.video.push(beside(3));
    expect(problem(value)).toContain('at most 4 replays at once');
  });

  it('refuses a play on a card, a background, a song and a media clip', () => {
    for (const [list, track] of [
      ['video', 0],
      ['video', 4],
      ['audio', 2],
      ['audio', 3],
    ] as const) {
      expect(
        problemOfDamaged((value) => (value[list][track].clips[0].play = 2)),
        `${list} ${track}`,
      ).toContain(`timeline.${list}[${track}].clips[0] must be an object with the fields`);
    }
  });

  it('holds each clip within the range of its own play', () => {
    expect(problemOfDamaged((value) => (value.video[2].clips[0].inPoint = 4000))).toBe(
      'timeline.video[2].clips[0].inPoint must be a range that starts inside the replay (5000 to 40000 ms of the beatmap)',
    );
    expect(problemOfDamaged((value) => (value.audio[1].clips[0].inPoint = 4000))).toContain(
      '(5000 to 40000 ms',
    );
    expect(problemOfDamaged((value) => (value.video[1].clips[0].inPoint = 900))).toContain(
      '(1000 to 61000 ms',
    );
    // An element of the second play reads the plays as a whole, and no further.
    expect(problemOfDamaged((value) => (value.video[3].clips[1].replay.inPoint = 4000))).toBeNull();
    expect(problemOfDamaged((value) => (value.video[3].clips[1].replay.inPoint = 900))).toContain(
      '(1000 to 61000 ms',
    );
  });

  it('holds the song within the range of both plays', () => {
    const from = (inPoint: number, own: number, other: number) =>
      problemOfDamaged((value) => {
        value.playExtent.start = own;
        value.others[0].playExtent.start = other;
        for (const track of value.video) track.clips = [];
        value.audio[1].clips = [];
        value.audio[0].clips[0].inPoint = inPoint;
      });
    expect(from(1000, 5000, 1000)).toBeNull();
    expect(from(1000, 1000, 5000)).toBeNull();
    expect(from(900, 5000, 1000)).toContain('(1000 to 61000 ms');
  });
});

describe('the readers of stored data', () => {
  const unknown =
    'an object with the fields clockRate, playExtent, video, audio, groups, links, master';

  it('refuse other plays as they do a field nobody knows', () => {
    const stored = (value: unknown): string | null =>
      editTimelineProblem(value, { looks: 'stored', assets: [CLIP_FILE] });
    expect(stored(valid())).toBe(`timeline must be ${unknown}`);
    expect(stored({ ...timeline(), nobody: 1 })).toBe(`timeline must be ${unknown}`);
    const job = sampleReplayJob();
    expect(
      parseExportJob({ ...job, timeline: { ...job.timeline, others: second(0, 9000) } }),
    ).toEqual({ error: `timeline must be ${unknown}` });
  });

  it('refuse a play on a clip of a layout preset', () => {
    const tracks = structuredClone(DEFAULT_PRESET_TRACKS) as Damaged;
    const check = (): string | null =>
      firstProblem(() =>
        checkLayoutPresetTracks(tracks, 'tracks', { looks: 'stored', assets: [] }),
      );
    expect(check()).toBeNull();
    const track = tracks.video.find((entry: Damaged) => entry.clips?.length > 0);
    track.clips[0].play = 2;
    expect(check()).toMatch(/clips\[0\] must be an object with the fields/);
  });

  it('take a layout saved from a time line with two plays', () => {
    const saved = layoutPresetTracksOf(sideBySide(), 20);
    const clips = saved.video.flatMap((track) => ('clips' in track ? track.clips : []));
    expect(clips.map((clip) => clip.id)).toEqual(expect.arrayContaining(['e1', 'e2']));
    expect(clips.find((clip) => clip.id === 'e2')).toMatchObject({ play: 2 });
    const check = (plays: 1 | 2): string | null =>
      firstProblem(() =>
        checkLayoutPresetTracks(saved, 'tracks', { looks: 'stored', assets: [] }, plays),
      );
    expect(check(2)).toBeNull();
    expect(check(1)).toContain('must be an object with the fields');
  });
});
