/** The time line of a new video of two plays, whichever failed or started first. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import { buildTwoPlaysTimeline } from '../src/edit/build-two-plays.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type { AudioClip, EditTimeline, VideoClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { DEFAULT_PLAYFIELD_SEED } from '../src/edit/playfield-look.ts';
import { comparesPlays, playOf } from '../src/edit/plays.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { arrangeTwoPlays } from '../src/edit/two-plays-arrangement.ts';
import { applyBuiltinLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { builtinLayoutPresetById } from '../src/layout-presets/builtin-two-plays-presets.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { LOOK_IDS, themeIdOfLook } from '../src/theme/looks.ts';
import { facts } from './edit-fixtures.ts';
import { newVideo, twoPlays } from './two-plays-fixtures.ts';

const PASSED = facts({});
const FAILED = facts({ end: 40_000, failTime: 40_000 });

const problemOf = (timeline: EditTimeline) =>
  editTimelineProblem(timeline, {
    looks: 'resolved',
    styles: BUILTIN_STYLES,
    assets: [],
    severalPlays: true,
  });

const clipsOf = (timeline: EditTimeline): (VideoClip | AudioClip)[] =>
  [...timeline.video, ...timeline.audio].flatMap((track): (VideoClip | AudioClip)[] => track.clips);
const byId = (timeline: EditTimeline, id: string) =>
  clipsOf(timeline).find((clip) => clip.id === id)!;
const spanOf = (timeline: EditTimeline, id: string): [number, number] => {
  const clip = byId(timeline, id);
  return [clip.start, clipEnd(clip, timeline.clockRate)];
};

describe('the time line of two plays', () => {
  const shapes = ['horizontal', 'vertical'] as const;
  it.each(
    LOOK_IDS.flatMap((look) =>
      shapes.flatMap((shape) => ([1, 2] as const).map((left) => ({ look, shape, left }))),
    ),
  )('has the arrangement of $look, $shape, with play $left on the left', (wanted) => {
    const timeline = newVideo(FAILED, PASSED, wanted);
    expect(problemOf(timeline)).toBeNull();
    expect(timeline.shape).toBe(wanted.shape === 'vertical' ? 'vertical' : undefined);
    const { playfields, elements } = arrangeTwoPlays(wanted.shape, wanted.left, wanted.look);
    const clips = timeline.video.flatMap((track): VideoClip[] => track.clips);
    const pictures = clips.filter(({ kind }) => kind === 'playfield' || kind === 'fail');
    expect(pictures).toHaveLength(3);
    for (const { transform, ...clip } of pictures) {
      const place = playfields.find(({ play }) => play === playOf(clip as VideoClip))!;
      expect(transform.rect).toEqual(place.rect);
      expect(transform.crop.value).toEqual(place.crop);
    }
    const shown = clips.flatMap((clip) =>
      clip.kind === 'element'
        ? [
            {
              type: clip.type,
              styleId: clip.styleId,
              options: clip.options,
              play: comparesPlays(clip) ? null : playOf(clip),
              rect: clip.transform.rect,
            },
          ]
        : [],
    );
    expect(shown).toHaveLength(elements.length);
    expect(shown).toEqual(expect.arrayContaining([...elements]));
    for (const clip of clips) {
      if (clip.kind === 'element') expect(clip.theme.baseId).toBe(themeIdOfLook(wanted.look));
    }
  });

  it('has a folder for each player, and the player in the names of what is not in it', () => {
    const { video, audio, groups } = newVideo(PASSED, PASSED);
    expect(
      video.map(({ name, group }) => [name, groups.find(({ id }) => id === group)?.name ?? null]),
    ).toEqual([
      ['Background', null],
      ['Playfield · Made Up', null],
      ['Playfield · Invented', null],
      ['Accuracy', 'Invented'],
      ['Player info', 'Invented'],
      ['Accuracy', 'Made Up'],
      ['Player info', 'Made Up'],
      ['Map info bar', null],
      ['Comparison', null],
      ['Cards', null],
    ]);
    expect(audio.map(({ name }) => name)).toEqual([
      'Gameplay audio · Made Up',
      'Gameplay audio · Invented',
      'Card music',
    ]);
  });

  it('takes two players of one name, and the longest names', () => {
    for (const player of ['Made Up', 'W'.repeat(60)]) {
      const timeline = newVideo(PASSED, PASSED, { players: [player, player] });
      expect(problemOf(timeline)).toBeNull();
      expect(timeline.groups.map(({ name }) => name)).toEqual([
        player.slice(0, 40),
        player.slice(0, 40),
      ]);
    }
  });

  it('cuts long names before what tells two plays of one player apart', () => {
    const marks = [' · 2026-11-08 21:04', ' · 2026-11-09 21:04'] as const;
    const players = marks.map((mark) => `Somebody Fake · HDHRFL${mark}`) as [string, string];
    const { groups, video, audio } = newVideo(PASSED, PASSED, { players });
    const names = [...groups, ...video, ...audio].map(({ name }) => name);
    for (const mark of marks) {
      expect(names).toContain(`Somebody Fake · HDHR…${mark}`);
      expect(names).toContain(`Gameplay audio · Som…${mark}`);
    }
    expect(names.every((name) => name.length <= 40)).toBe(true);
  });

  it('has the whole sound of the first play, and of the second what it alone does', () => {
    const mix = { ...DEFAULT_TIMELINE_RULES.mix };
    mix.gameplay = { volumeDb: -3, stems: { musicDb: -6, hitsoundsDb: -2, effectsDb: 1 } };
    const timeline = newVideo(FAILED, FAILED, {
      rules: { ...DEFAULT_TIMELINE_RULES, mix },
    });
    const stems = (play: number) =>
      timeline.audio.flatMap((track): AudioClip[] =>
        (track.clips as AudioClip[]).filter(
          (clip) => clip.kind === 'gameplayAudio' && playOf(clip) === play,
        ),
      );
    expect(stems(1).map((clip) => 'stems' in clip && clip.stems)).toEqual([
      mix.gameplay.stems,
      mix.gameplay.stems,
    ]);
    const quiet = { musicDb: -60, hitsoundsDb: -60, effectsDb: 0 };
    expect(stems(2).map((clip) => 'stems' in clip && clip.stems)).toEqual([quiet, quiet]);
    expect(timeline.audio.slice(0, 2).map(({ volumeDb }) => volumeDb)).toEqual([-3, -3]);
  });

  it('starts each clip with its own copy of the look', () => {
    const seed = { ...structuredClone(DEFAULT_PLAYFIELD_SEED), ignoreBeatmapHitsounds: true };
    seed.look.skinId = 'made-up-skin';
    const timeline = newVideo(FAILED, PASSED, { seed });
    const looks = timeline.video.flatMap((track) =>
      track.clips.flatMap((clip) => ('look' in clip ? [clip.look] : [])),
    );
    expect(looks).toEqual([seed.look, seed.look, seed.look]);
    expect(new Set([...looks, seed.look]).size).toBe(4);
    for (const clip of timeline.audio.flatMap((track): AudioClip[] => track.clips)) {
      expect(clip).toMatchObject({ skinId: 'made-up-skin', ignoreBeatmapHitsounds: true });
    }
  });

  it('fades out the failure effect that ends a play, as the rules say', () => {
    const { durationMs } = DEFAULT_TIMELINE_RULES.failure.out!;
    expect(newVideo(FAILED, PASSED).video.flatMap(({ transitions }) => transitions)).toMatchObject([
      { durationMs, at: { edge: 'end', clip: 'fail' } },
    ]);
  });

  it('has one background under both to the end of the last failure effect', () => {
    const backgrounds = structuredClone(DEFAULT_BACKGROUNDS);
    backgrounds.gameplay.dim = 0.35;
    const { effectMs } = DEFAULT_TIMELINE_RULES.failure;
    const late = facts({ end: 60_500, failTime: 60_500 });
    const timeline = newVideo(FAILED, late, { backgrounds });
    const found = clipsOf(timeline).filter(({ kind }) => kind === 'background');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ start: 0, duration: 59_500 + effectMs, dim: 0.35 });
    const usual = byId(newVideo(PASSED, PASSED), 'background-gameplay');
    expect(usual).toMatchObject(DEFAULT_BACKGROUNDS.gameplay);
    expect(found[0]).toMatchObject({ transform: { rect: null } });
  });

  it('keeps both at the same moment of the beatmap', () => {
    const early = facts({ start: 400, end: 61_000, clockRate: 1.5 });
    const later = facts({ start: 1000, end: 61_000, clockRate: 1.5 });
    for (const [first, second] of [
      [early, later],
      [later, early],
    ] as const) {
      const timeline = newVideo(first, second);
      expect(problemOf(timeline)).toBeNull();
      const starts = [byId(timeline, 'playfield-1'), byId(timeline, 'playfield-2')].map(
        (clip) => clip.start - (clip as { inPoint: number }).inPoint / 1.5,
      );
      expect(starts[0]).toBeCloseTo(starts[1]!, 6);
      const whole = [0, 60_600 / 1.5];
      for (const id of ['comparison-clip', 'map-info-clip', 'background-gameplay']) {
        const span = spanOf(timeline, id);
        expect(span[0]).toBe(whole[0]);
        expect(span[1]).toBeCloseTo(whole[1]!, 6);
      }
      // What says who played and how lasts as long as the plays do, whichever it is of.
      for (const play of [1, 2]) {
        for (const id of [`player-info-${play}-clip`, `accuracy-${play}-clip`]) {
          expect(spanOf(timeline, id)).toEqual(spanOf(timeline, 'comparison-clip'));
          expect(byId(timeline, id)).toMatchObject({
            replay: (byId(timeline, 'comparison-clip') as { replay: object }).replay,
          });
        }
      }
    }
  });

  it('links each picture to its sound, fades and all', () => {
    const { links } = newVideo(FAILED, FAILED);
    expect(links).toEqual([
      { id: 'link-fail', clips: ['fail', 'fail-audio'], fadesLinked: true },
      { id: 'link-fail-2', clips: ['fail-2', 'fail-audio-2'], fadesLinked: true },
      { id: 'link-playfield-1', clips: ['gameplay-audio-1', 'playfield-1'], fadesLinked: true },
      { id: 'link-playfield-2', clips: ['gameplay-audio-2', 'playfield-2'], fadesLinked: true },
    ]);
  });

  it('goes on with the song when the first play fails before the second ends', () => {
    const timeline = newVideo(FAILED, PASSED);
    expect(spanOf(timeline, 'playfield-1')).toEqual([0, 39_000]);
    expect(spanOf(timeline, 'gameplay-audio-1')).toEqual([0, 60_000]);
    // What the failed play scored stays written for as long as the other one plays.
    for (const id of ['player-info-1-clip', 'accuracy-1-clip']) {
      expect(spanOf(timeline, id), id).toEqual([0, 60_000]);
    }
    expect(byId(timeline, 'fail-audio').start).toBe(39_000);
    expect(timeline.audio.map(({ name }) => name)).toContain('Fail sound · Made Up');
    const other = newVideo(PASSED, FAILED);
    expect(spanOf(other, 'gameplay-audio-2')).toEqual([0, 39_000]);
    expect(other.audio.map(({ clips }) => clips.length)).toEqual([1, 2, 0]);
  });

  it('starts the song with the earliest play, and needs no fitting then', () => {
    const early = facts({ start: -2000 });
    const timeline = newVideo(PASSED, early);
    expect(problemOf(timeline)).toBeNull();
    expect(spanOf(timeline, 'playfield-1')).toEqual([3000, 63_000]);
    expect(spanOf(timeline, 'gameplay-audio-1')).toEqual([0, 63_000]);
    expect(byId(timeline, 'gameplay-audio-1')).toMatchObject({ inPoint: -2000, outPoint: 61_000 });
    expect(fitTimelineToPlay(timeline, twoPlays(PASSED, early))).toEqual(timeline);
  });

  it('refuses plays of two clock rates and a play too short to show', () => {
    expect(() => newVideo(PASSED, facts({ clockRate: 1.5 }))).toThrow(RangeError);
    expect(() => newVideo(PASSED, facts({ end: 1200 }))).toThrow(RangeError);
  });
});

describe('the time line of two plays laid out by the tracks of a layout preset', () => {
  const tracks = () =>
    structuredClone(
      applyBuiltinLayoutPreset(builtinLayoutPresetById('builtin:riso-of-two')!, BUILTIN_STYLES)
        .tracks,
    );
  const build = (
    laidOut: ReturnType<typeof tracks>,
    report?: { unplaced: number; dropped: number },
  ) =>
    buildTwoPlaysTimeline(
      {
        rules: DEFAULT_TIMELINE_RULES,
        facts: twoPlays(PASSED, FAILED),
        second: { kind: 'replay', hash: 'b'.repeat(32) },
        players: ['Made Up', 'Invented'],
        look: 'riso',
        tracks: laidOut,
      },
      report,
    );

  it('tells how many of their clips have no place', () => {
    const laidOut = tracks();
    const clip = laidOut.video.flatMap((entry) => ('clips' in entry ? entry.clips : []))[0]!;
    clip.timing = {
      // It ends before it starts: there is no place for it.
      start: { to: 'sceneStart', scene: 'results', offset: 100 },
      end: { to: 'sceneStart', scene: 'beatmapCard', offset: 0 },
    };
    const report = { unplaced: -1, dropped: -1 };
    const timeline = build(laidOut, report);
    expect(report).toEqual({ unplaced: 1, dropped: 0 });
    expect(build(laidOut)).toEqual(timeline);
    const fitting = { unplaced: -1, dropped: -1 };
    build(tracks(), fitting);
    expect(fitting).toEqual({ unplaced: 0, dropped: 0 });
  });
});
