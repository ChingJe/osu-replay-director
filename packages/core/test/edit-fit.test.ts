import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { checkEditTimeline } from '../src/edit/check-edit-timeline.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type { EditTimeline, PlayfieldClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { SCENE_CLIP_LIMITS } from '../src/edit/limits.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { firstProblem } from '../src/field-checks.ts';
import { defaultLayout } from '../src/layout/layout.ts';
import {
  FACTS,
  addedElement,
  audioTrack,
  element,
  facts,
  gameplay,
  layoutWithMedia,
  playAudio,
  scene,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';

describe('fitTimelineToPlay', () => {
  function built(play: Partial<PlayFacts['play']> = {}, layout = layoutWithMedia()): EditTimeline {
    return buildEditTimeline({
      rules: DEFAULT_TIMELINE_RULES,
      layout,
      tracks: null,
      facts: facts(play),
    });
  }

  const valid = (value: EditTimeline, layout = layoutWithMedia()) =>
    firstProblem(() => checkEditTimeline(value, 'timeline', { layout, assets: [] }));
  const clip = (value: EditTimeline, id: string) =>
    [...value.video, ...value.audio]
      .flatMap((t) => t.clips as { id: string }[])
      .find((c) => c.id === id) as never as {
      start: number;
      duration: number;
      inPoint: number;
      outPoint: number;
      disabled: boolean;
    };

  it('changes nothing when the facts are those the time line was cut for', () => {
    const value = built();
    const fitted = fitTimelineToPlay(value, FACTS);
    expect(fitted).toStrictEqual(value);
    expect(fitted).not.toBe(value);
  });

  it('leaves a time line bit for bit as it was when the extent and the rate are the same', () => {
    // Clips inside the play, on their own tracks, at times that do not divide evenly by the rate:
    // mapping their edges through beatmap time and back used to move them by the last bit.
    for (let end = 100_001.5; end < 100_141; end += 0.37) {
      const play = { start: 1234.5, end, clockRate: 1.5 };
      const value = built(play);
      const playfield = clip(value, 'playfield-1');
      value.video.push(
        videoTrack('plain', [
          element('plain', 'text-1', playfield.start + 1234.567 + end / 7, 4321.123 + end / 11),
        ]),
        videoTrack('reading', [
          element('reading', 'text-1', playfield.start + 100.3 + end / 13, 3333.3 + end / 17, {
            replay: { inPoint: 2345.67 },
          }),
        ]),
      );
      value.video.push(
        videoTrack('whole', [
          // Over the whole play, as a HUD element is: its range ends where the play does, give or take a bit.
          element('whole', 'text-1', playfield.start, (end - 1234.5) / 1.5, {
            replay: { inPoint: 1234.5 },
          }),
        ]),
        videoTrack('held', [
          // Held at the last state: its range ends past the play's.
          element('held', 'text-1', playfield.start + 100.7 + end / 19, 99_999.1 + end / 23, {
            replay: { inPoint: end - 3000.3 },
          }),
        ]),
      );
      expect(fitTimelineToPlay(value, facts(play))).toStrictEqual(value);
    }
  });

  it('leaves a time line as it was for whole-ms plays, whose built lengths are off by a bit', () => {
    // A clip over the whole play at 1.5x is built with a length that is not exactly its range over
    // the rate; fitting it again must not move it to the nearest number.
    for (const start of [0, 1234]) {
      for (let end = 90_000; end < 90_120; end += 1) {
        const play = { start, end, clockRate: 1.5 };
        const value = built(play);
        expect(fitTimelineToPlay(value, facts(play))).toStrictEqual(value);
      }
    }
  });

  it('fits a new rate: gameplay lasts its range over it, what follows moves, linked clips stay together', () => {
    const value = built();
    const before = structuredClone(value);
    const fitted = fitTimelineToPlay(value, facts({ clockRate: 1.5 }));
    expect(value).toStrictEqual(before);
    expect(fitted.clockRate).toBe(1.5);
    expect(clip(fitted, 'playfield-1').start).toBe(10_000);
    expect(clipEnd(clip(fitted, 'playfield-1') as never, 1.5)).toBe(50_000);
    expect(clip(fitted, 'results').start).toBe(50_000);
    expect(clip(fitted, 'gameplay-audio-1')).toMatchObject({
      start: 10_000,
      inPoint: 1000,
      outPoint: 61_000,
    });
    expect(clip(fitted, 'results-music').start).toBe(50_000);
    // The HUD over the whole play still covers it.
    expect(clip(fitted, 'element-2-1')).toMatchObject({ start: 10_000, duration: 40_000 });
    // The video element's sound stays with its picture.
    const video = fitted.links.find((link) => link.clips.some((id) => id.startsWith('element-')))!;
    for (const id of video.clips) {
      expect(clip(fitted, id)).toMatchObject({ start: 10_000, duration: 40_000 });
    }
    // The results and their song stay together.
    expect(clip(fitted, 'results-music').start).toBe(clip(fitted, 'results').start);
    expect(valid(fitted)).toBe(null);
  });

  it('holds shorter fades on every clip that gets shorter (gameplay, its HUD and its sound)', () => {
    const value = built();
    // The 60 s play has fades of 30 s in and 30 s out, as its HUD and sound have.
    for (const id of ['playfield-1', 'gameplay-audio-1', 'element-2-1']) {
      Object.assign(clip(value, id), { fadeInMs: 30_000, fadeOutMs: 30_000 });
    }
    expect(valid(value)).toBe(null);
    // DT 1.5: the play lasts 40 s.
    const fitted = fitTimelineToPlay(value, facts({ clockRate: 1.5 }));
    for (const id of ['playfield-1', 'gameplay-audio-1', 'element-2-1']) {
      const faded = clip(fitted, id) as unknown as { fadeInMs: number; fadeOutMs: number };
      expect(faded.fadeInMs, id).toBe(30_000);
      expect(faded.fadeInMs + faded.fadeOutMs, id).toBeLessThanOrEqual(40_000);
    }
    expect(valid(fitted)).toBe(null);
  });

  it('keeps the links of the clips it fits', () => {
    const value = built();
    const fitted = fitTimelineToPlay(value, facts({ clockRate: 0.75 }));
    expect(fitted.links).toStrictEqual(value.links);
  });

  it('moves the edges that follow the play with it, and keeps the others within it', () => {
    const fitted = fitTimelineToPlay(built(), facts({ start: 5000 }));
    expect(clip(fitted, 'playfield-1')).toMatchObject({
      start: 10_000,
      inPoint: 5000,
      outPoint: 61_000,
    });
    expect(clip(fitted, 'results').start).toBe(66_000);
    expect(clip(fitted, 'element-2-1')).toMatchObject({ start: 10_000, duration: 56_000 });
    expect(valid(fitted)).toBe(null);
    // An edge the user trimmed stays where it was.
    const trimmed = built();
    const play = trimmed.video.find((track) => track.id === 'playfield')!.clips[0] as PlayfieldClip;
    expect(play.id).toBe('playfield-1');
    play.inPoint = 3000;
    play.start = 10_000;
    const sound = clip(trimmed, 'gameplay-audio-1');
    sound.inPoint = 3000;
    const kept = fitTimelineToPlay(trimmed, facts({ start: 2000, end: 71_000 }));
    expect(clip(kept, 'playfield-1')).toMatchObject({ inPoint: 3000, outPoint: 71_000 });
    expect(clip(kept, 'gameplay-audio-1')).toMatchObject({ inPoint: 3000, outPoint: 71_000 });
  });

  it('keeps an element at the same beatmap time inside the play', () => {
    const layout = defaultLayout();
    layout.elements.push(addedElement('custom-clip', 'video'));
    const value = built({}, layout);
    const moving = value.video
      .flatMap((t) => t.clips)
      .find((c) => c.kind === 'element' && c.elementId === 'custom-clip')!;
    // From 5 s into the play (beatmap 6,000) for 3 s.
    Object.assign(moving, { start: 15_000, duration: 3000 });
    const fitted = fitTimelineToPlay(value, facts({ clockRate: 2 }));
    const moved = clip(fitted, moving.id);
    expect(moved.start).toBe(12_500);
    expect(moved.duration).toBe(1500);
    expect(valid(fitted, layout)).toBe(null);
  });

  it('disables a playfield clip left with too little of the play, with its audio', () => {
    const value = timeline({
      video: [
        videoTrack('v', [gameplay('a', 0, 1000, 11_000), gameplay('b', 10_000, 40_000, 50_000)]),
      ],
      audio: [
        audioTrack('s', [
          playAudio('sa', 0, 1000, 11_000),
          playAudio('sb', 10_000, 40_000, 50_000),
        ]),
      ],
      links: [
        { id: 'la', clips: ['a', 'sa'], fadesLinked: true },
        { id: 'lb', clips: ['b', 'sb'], fadesLinked: true },
      ],
    });
    const fitted = fitTimelineToPlay(value, facts({ end: 30_000 }));
    expect(clip(fitted, 'b')).toMatchObject({ disabled: true, inPoint: 29_500, outPoint: 30_000 });
    expect(clip(fitted, 'sb')).toMatchObject({ disabled: true, inPoint: 29_500, outPoint: 30_000 });
    expect(clip(fitted, 'a').disabled).toBe(false);
    expect(
      firstProblem(() =>
        checkEditTimeline(fitted, 'timeline', { layout: defaultLayout(), assets: [] }),
      ),
    ).toBe(null);
  });

  it('keeps the background under the play and the overlays over it with the play, and stores the extent', () => {
    const layout = layoutWithMedia();
    layout.elements.push(addedElement('custom-title', 'text'));
    const value = built({}, layout);
    const title = value.video
      .flatMap((track) => track.clips)
      .find((c) => c.kind === 'element' && c.elementId === 'custom-title')!;
    const fitted = fitTimelineToPlay(value, facts({ clockRate: 2, start: 5000 }));
    expect(fitted.clockRate).toBe(2);
    expect(fitted.playExtent).toEqual({ start: 5000, end: 61_000 });
    // 56 s of the replay at twice the speed: 28 s from 10 s.
    expect(clip(fitted, 'playfield-1')).toMatchObject({ start: 10_000, inPoint: 5000 });
    expect(clipEnd(clip(fitted, 'playfield-1') as never, 2)).toBe(38_000);
    expect(clip(fitted, 'background-gameplay')).toMatchObject({ start: 10_000, duration: 28_000 });
    expect(clip(fitted, 'results').start).toBe(38_000);
    expect(clip(fitted, 'background-results').start).toBe(38_000);
    // A text that read the whole replay reads it all and stretches with it.
    expect(clip(fitted, title.id)).toMatchObject({ start: 10_000, duration: 28_000 });
    expect(valid(fitted, layout)).toBe(null);
  });

  it('lets the lowest track that reads the replay set the map', () => {
    const value = timeline({
      video: [
        videoTrack('low', [gameplay('lo', 0, 1000, 11_000)]),
        videoTrack('high', [gameplay('hi', 0, 1000, 6000)]),
        videoTrack('cards', [gameplay('after', 10_000, 11_000, 16_000)]),
      ],
    });
    const fitted = fitTimelineToPlay(value, facts({ clockRate: 2, end: 61_000 }));
    // `low` is 10 s of replay, 5 s now: what comes after it starts at 5 s, not 7.5 s as the
    // shorter clip above it would put it.
    expect(clip(fitted, 'lo')).toMatchObject({ start: 0 });
    expect(clip(fitted, 'after').start).toBe(5000);
    expect(valid(fitted)).toBe(null);
  });

  it('follows the playfield, not short pieces of an element on a track under it', () => {
    const value = timeline({
      video: [
        videoTrack('pieces', [
          element('h1', 'custom-text', 2000, 1000, { replay: { inPoint: 3000 } }),
          element('h2', 'custom-text', 8000, 1000, { replay: { inPoint: 9000 } }),
        ]),
        videoTrack('play', [gameplay('g', 0, 1000, 21_000)]),
        videoTrack('cards', [scene('card', 20_000, 5000)]),
      ],
    });
    expect(valid(value)).toBe(null);
    const fitted = fitTimelineToPlay(value, facts({ clockRate: 2 }));
    // 20 s of replay at twice the speed is 10 s: the card comes after it, and the pieces keep
    // their beatmap times inside it.
    expect(clip(fitted, 'g')).toMatchObject({ start: 0 });
    expect(clip(fitted, 'card').start).toBe(10_000);
    expect(clip(fitted, 'h1')).toMatchObject({ start: 1000, duration: 500 });
    expect(clip(fitted, 'h2')).toMatchObject({ start: 4000, duration: 500 });
    expect(valid(fitted)).toBe(null);
  });

  it('keeps the length of a card that was lengthened past a minute when the play is fitted again', () => {
    // A card ten minutes long (it was lengthened with a longer video) keeps its length.
    const value = timeline({
      video: [
        videoTrack('play', [gameplay('g', 0, 1000, 21_000)]),
        videoTrack('cards', [scene('card', 20_000, 600_000)]),
      ],
    });
    expect(valid(value)).toBe(null);
    const fitted = fitTimelineToPlay(value, facts({ clockRate: 2 }));
    expect(clip(fitted, 'card').duration).toBe(600_000);
    expect(valid(fitted)).toBe(null);
  });

  it('keeps a card within the longest card clip when the play is fitted', () => {
    const value = timeline({
      video: [
        videoTrack('play', [gameplay('g', 0, 1000, 21_000)]),
        videoTrack('cards', [scene('card', 20_000, SCENE_CLIP_LIMITS.max - 20_000)]),
      ],
    });
    // The play ends sooner at twice the speed, and the card moves with it: still inside the limit.
    const fitted = fitTimelineToPlay(value, facts({ clockRate: 2 }));
    expect(clip(fitted, 'card').duration).toBeLessThanOrEqual(SCENE_CLIP_LIMITS.max);
    expect(valid(fitted)).toBe(null);
  });

  it('moves a clip that comes after the replay as a whole and a clip inside it with its beatmap time', () => {
    const layout = layoutWithMedia();
    layout.elements.push(addedElement('custom-clip', 'video'), addedElement('custom-end', 'image'));
    const value = built({}, layout);
    const find = (elementId: string) =>
      value.video
        .flatMap((t) => t.clips)
        .find((c) => c.kind === 'element' && c.elementId === elementId)!;
    // The image sits 3 s after the results began; the video is inside the replay.
    Object.assign(find('custom-end'), { start: 73_000, duration: 2000 });
    Object.assign(find('custom-clip'), { start: 15_000, duration: 3000 });
    const fitted = fitTimelineToPlay(value, facts({ clockRate: 2 }));
    // The play is 30 s now, not 60: what was after it is 30 s earlier.
    expect(clip(fitted, find('custom-end').id)).toMatchObject({ start: 43_000, duration: 2000 });
    expect(clip(fitted, find('custom-clip').id)).toMatchObject({ start: 12_500, duration: 1500 });
  });

  it('refuses facts without a play to show', () => {
    expect(() => fitTimelineToPlay(built(), facts({ end: 1100 }))).toThrow(RangeError);
    expect(() => fitTimelineToPlay(built(), facts({ clockRate: 0 }))).toThrow(RangeError);
    // Outside the bounds a time line may have (0.1–10).
    expect(() => fitTimelineToPlay(built(), facts({ clockRate: 0.05 }))).toThrow(RangeError);
    expect(() => fitTimelineToPlay(built(), facts({ clockRate: 11 }))).toThrow(RangeError);
  });
});
