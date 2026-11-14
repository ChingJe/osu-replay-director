/**
 * Putting a library file on the time line also puts it in the project's media list, in the same
 * step of the history.
 */
import { describe, expect, it, vi } from 'vitest';
import { MAX_ASSETS, defaultLayout } from '@ord/core';
import {
  DEFAULT_BACKGROUNDS,
  DEFAULT_TIMELINE_RULES,
  EDIT_LIMITS,
  timelineEnd,
} from '@ord/core/edit';
import type { AssetRef } from '@ord/core';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import { DEFAULT_MEDIA_PREFS } from '../src/prefs/media-prefs.ts';
import type { LongAnswer, LongQuestion } from '../src/studio/media/long-video.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

const PICTURE = 'b'.repeat(64);
const OTHER = 'e'.repeat(64);
const SOUND = 'c'.repeat(64);
const VIDEO = 'd'.repeat(64);

/** What the library records of a file's sound tracks (`AssetInfo.sounds`), by hash. */
const recorded = new Map<string, { tracks: number[]; mix: boolean }>();

/** Files the library lost meanwhile. */
const gone = new Set<string>();

vi.mock('../src/assets/asset-catalogue.ts', () => ({
  assetType: (sha256: string) => (sha256 === SOUND ? 'wav' : sha256 === VIDEO ? 'mp4' : 'png'),
  knownAssets: () =>
    new Map(
      [
        { sha256: SOUND, type: 'wav', name: 'voice.wav', bytes: 1, durationMs: 2000 },
        { sha256: VIDEO, type: 'mp4', name: 'clip.mp4', bytes: 1, durationMs: 4010 },
        { sha256: PICTURE, type: 'png', name: 'logo.png', bytes: 1, durationMs: null },
        { sha256: OTHER, type: 'png', name: 'other.png', bytes: 1, durationMs: null },
      ]
        .filter((asset) => !gone.has(asset.sha256))
        .map((asset) => [
          asset.sha256,
          recorded.has(asset.sha256) ? { ...asset, sounds: recorded.get(asset.sha256) } : asset,
        ]),
    ),
  mediaLengths: () => new Map([[SOUND, 2000]]),
}));

/** The shapes the files have; a file not listed cannot be read. */
const shapes = new Map<
  string,
  { width: number; height: number; durationMs?: number; soundTracks?: number }
>();
vi.mock('../src/assets/media-shape.ts', () => ({
  mediaShape: async (sha256: string) => {
    const shape = shapes.get(sha256);
    return shape === undefined ? null : { durationMs: null, soundTracks: 0, ...shape };
  },
}));

/** The toasts shown, with the buttons they offered. */
const toasts: { message: string; kind: string; actions: { label: string; run(): void }[] }[] = [];
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (
    message: string,
    kind: string,
    options: {
      action?: { label: string; run(): void };
      actions?: { label: string; run(): void }[];
    } = {},
  ) => {
    toasts.push({
      message,
      kind,
      actions: options.actions ?? (options.action === undefined ? [] : [options.action]),
    });
    return { dismiss: () => {} };
  },
}));

const { addAndReport } = await import('../src/studio/library-add.ts');

function project(media: AssetRef[] = []): StudioProject {
  return {
    layout: defaultLayout(),
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    layoutPresetId: null,
    edited: false,
    thumbnail: {} as StudioProject['thumbnail'],
    media,
    thumbnailSource: { kind: 'project' },
    youtube: {} as StudioProject['youtube'],
  };
}

const PARAMS = {
  rules: DEFAULT_TIMELINE_RULES,
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
  extendEndCard: false,
};
const OPTIONS = {
  scene: 'gameplay',
  playhead: 0,
  drop: null,
  params: PARAMS,
  fit: () => {},
  // Nothing in these tests is long: a question would be a failure.
  long: {
    prefs: () => DEFAULT_MEDIA_PREFS.longVideo,
    ask: () => Promise.reject(new Error('A long video was asked about')),
    remember: () => {},
  },
} as const;

describe('adding a library file to the time line', () => {
  it('lists it in the media list, as one step with its element and clip', async () => {
    const state = newState(project(), FACTS);
    const told: string[] = [];
    await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, (p) => told.push(p));
    expect(told).toEqual([]);
    expect(state.project.media).toEqual([{ sha256: PICTURE, type: 'png', name: 'logo.png' }]);
    expect(state.layout.elements.some((e) => e.options.file === PICTURE)).toBe(true);
    // One undo takes the list, the element and its clip back together.
    expect(state.undo()).not.toBeNull();
    expect(state.project.media).toEqual([]);
    expect(state.layout.elements.some((e) => e.options.file === PICTURE)).toBe(false);
    expect(state.undoLabel).toBeNull();
  });

  it('gives the box of a picture its proportions, with the area and centre of the default box', async () => {
    shapes.set(PICTURE, { width: 1080, height: 1920 });
    try {
      const state = newState(project(), FACTS);
      await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, () => {});
      const rect = state.layout.elements.find((e) => e.options.file === PICTURE)!.rect!;
      // 9:16 with the area of 320 x 180, around (960, 540).
      expect(rect.width / rect.height).toBeCloseTo(9 / 16, 2);
      expect(rect.width * rect.height).toBeCloseTo(57_600, -2);
      expect(rect.x + rect.width / 2).toBeCloseTo(960, 1);
      expect(rect.y + rect.height / 2).toBeCloseTo(540, 1);
    } finally {
      shapes.delete(PICTURE);
    }
  });

  it('gives a picture that cannot be read the default box', async () => {
    const state = newState(project(), FACTS);
    await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, () => {});
    expect(state.layout.elements.find((e) => e.options.file === PICTURE)!.rect).toEqual({
      x: 800,
      y: 450,
      width: 320,
      height: 180,
    });
  });

  describe('a video', () => {
    const add = async (
      state: ReturnType<typeof newState>,
      options: Parameters<typeof addAndReport>[2] = OPTIONS,
    ) => {
      const told: string[] = [];
      await addAndReport(state, { kind: 'file', sha256: VIDEO }, options, (p) => told.push(p));
      expect(told).toEqual([]);
    };
    const clipsOf = (state: ReturnType<typeof newState>, elementId: string) =>
      state.timeline.video.flatMap((track) =>
        track.clips.filter(
          (clip): clip is ElementClip => clip.kind === 'element' && clip.elementId === elementId,
        ),
      );

    it('lasts as long as the video from the playhead, plays once, and brings its sound as a linked clip', async () => {
      shapes.set(VIDEO, { width: 1280, height: 720, durationMs: 4010, soundTracks: 1 });
      const state = newState(project(), FACTS);
      await add(state, { ...OPTIONS, playhead: 2500 });
      const element = state.layout.elements.find((e) => e.options.file === VIDEO)!;
      expect(element.options.loop).toBe(false);
      expect(element.options.audio).toBe('mix');
      const clips = clipsOf(state, element.id);
      expect(clips).toHaveLength(1);
      // 4010 ms is rounded to a whole number of frames.
      const frameMs = state.editContext().frameMs;
      expect(clips[0]).toMatchObject({ start: 2500, replay: null });
      expect(Math.abs(clips[0]!.duration - 4010)).toBeLessThanOrEqual(frameMs / 2);
      const sounds = state.timeline.audio.flatMap((track) => track.clips);
      const sound = sounds.find((c) => c.kind === 'media' && c.source.kind === 'element');
      expect(sound).toMatchObject({ start: 2500, duration: clips[0]!.duration, inPoint: 0 });
      expect(
        state.timeline.links.some(
          (l) => l.clips.includes(clips[0]!.id) && l.clips.includes(sound!.id),
        ),
      ).toBe(true);
      // One step takes the element, the clip, the sound and the link back.
      expect(state.undo()).not.toBeNull();
      expect(state.layout.elements.some((e) => e.options.file === VIDEO)).toBe(false);
      expect(state.timeline.links).toEqual(newTimeline().links);
      expect(state.timeline.audio).toEqual(newTimeline().audio);
      expect(state.undoLabel).toBeNull();
    });

    it('puts the clip on a frame of the video, not between two', async () => {
      shapes.set(VIDEO, { width: 1280, height: 720, durationMs: 1000, soundTracks: 0 });
      const state = newState(project(), FACTS);
      await add(state, { ...OPTIONS, playhead: 2503 });
      const element = state.layout.elements.find((e) => e.options.file === VIDEO)!;
      const { start } = clipsOf(state, element.id)[0]!;
      const { frameMs } = state.editContext();
      expect(start / frameMs).toBeCloseTo(Math.round(start / frameMs), 6);
      expect(Math.abs(start - 2503)).toBeLessThanOrEqual(frameMs / 2 + 1e-6);
    });

    it('mutes the video, and says why, when its sound has no audio track to be on', async () => {
      shapes.set(VIDEO, { width: 1280, height: 720, durationMs: 1000, soundTracks: 1 });
      const state = newState(project(), FACTS);
      // A time line with as many audio tracks as there may be.
      const template = state.timeline.audio[0]!;
      state.timeline.audio = [
        ...state.timeline.audio,
        ...Array.from(
          { length: EDIT_LIMITS.audioTracks - state.timeline.audio.length },
          (_, n) => ({
            ...structuredClone(template),
            id: `full-${n}`,
            clips: [],
          }),
        ),
      ];
      await add(state);
      const element = state.layout.elements.find((e) => e.options.file === VIDEO)!;
      expect(element.options.audio).toBe('muted');
      expect(
        state.timeline.links.some((link) => link.clips.some((id) => id.startsWith('element'))),
      ).toBe(false);
    });

    it('has no sound clip, and stays muted, when the video has no sound track', async () => {
      shapes.set(VIDEO, { width: 1280, height: 720, durationMs: 1000, soundTracks: 0 });
      const state = newState(project(), FACTS);
      const before = state.timeline.audio.length;
      await add(state);
      const element = state.layout.elements.find((e) => e.options.file === VIDEO)!;
      expect(element.options.audio).toBe('muted');
      expect(state.timeline.audio).toHaveLength(before);
    });

    it('lasts at least 100 ms', async () => {
      shapes.set(VIDEO, { width: 16, height: 9, durationMs: 10, soundTracks: 0 });
      const state = newState(project(), FACTS);
      await add(state);
      const element = state.layout.elements.find((e) => e.options.file === VIDEO)!;
      const clip = clipsOf(state, element.id)[0]!;
      expect(clip.duration).toBeGreaterThanOrEqual(100);
    });
  });

  it('puts a picture on a track of its own for 5 s from the playhead, outside the groups', async () => {
    const state = newState(project(), FACTS);
    await addAndReport(
      state,
      { kind: 'file', sha256: PICTURE },
      { ...OPTIONS, playhead: 7000 },
      () => {},
    );
    const track = state.timeline.video.at(-1)!;
    expect(track.group).toBeNull();
    expect(track.name).toBe('Image');
    expect(track.clips).toHaveLength(1);
    expect(track.clips[0]).toMatchObject({ kind: 'element', duration: 5000 });
    expect(track.clips[0]!.start).toBeCloseTo(7000, 6);
    // The clip is what is selected afterwards.
    expect(state.selected.clips).toEqual([track.clips[0]!.id]);
  });

  describe('the sound tracks of a video', () => {
    const add = async (state: ReturnType<typeof newState>) => {
      await addAndReport(state, { kind: 'file', sha256: VIDEO }, OPTIONS, () => {});
      const element = state.layout.elements.find((e) => e.options.file === VIDEO)!;
      const sounds = state.timeline.audio.flatMap((track) =>
        track.clips.flatMap((clip) =>
          clip.kind === 'media' && clip.source.kind === 'element'
            ? [{ clip, track: track.id }]
            : [],
        ),
      );
      return { element, sounds };
    };
    const two = () => shapes.set(VIDEO, { width: 16, height: 9, durationMs: 3000, soundTracks: 2 });

    it('has a clip for each track of a file whose choice was not recorded', async () => {
      two();
      const { sounds } = await add(newState(project(), FACTS));
      expect(sounds.map(({ clip }) => (clip as { stream: number }).stream)).toEqual([0, 1]);
      expect(new Set(sounds.map(({ track }) => track)).size).toBe(2);
    });

    it('has a clip for each track chosen when the file was imported, linked to the picture', async () => {
      two();
      recorded.set(VIDEO, { tracks: [1], mix: false });
      try {
        const state = newState(project(), FACTS);
        const { element, sounds } = await add(state);
        expect(sounds.map(({ clip }) => (clip as { stream: number }).stream)).toEqual([1]);
        const picture = state.timeline.video
          .flatMap((track) => track.clips)
          .find((clip) => clip.kind === 'element' && clip.elementId === element.id)!;
        const link = state.timeline.links.find((l) => l.clips.includes(picture.id))!;
        expect(link.clips.sort()).toEqual([picture.id, sounds[0]!.clip.id].sort());
        expect(element.options.audio).toBe('mix');
      } finally {
        recorded.delete(VIDEO);
      }
    });

    it('mixes the tracks into one clip when they were imported mixed', async () => {
      two();
      recorded.set(VIDEO, { tracks: [0, 1], mix: true });
      try {
        const { sounds } = await add(newState(project(), FACTS));
        expect(sounds).toHaveLength(1);
        expect(sounds[0]!.clip).toMatchObject({ stream: 0, streams: [0, 1] });
      } finally {
        recorded.delete(VIDEO);
      }
    });

    it('has no sound clip, and is muted, when no track was chosen', async () => {
      two();
      recorded.set(VIDEO, { tracks: [], mix: false });
      try {
        const { element, sounds } = await add(newState(project(), FACTS));
        expect(sounds).toEqual([]);
        expect(element.options.audio).toBe('muted');
      } finally {
        recorded.delete(VIDEO);
      }
    });
  });

  it('puts a dropped file on the track it was dropped on when it is free there', async () => {
    const state = newState(project(), FACTS);
    await addAndReport(
      state,
      { kind: 'file', sha256: SOUND },
      { ...OPTIONS, drop: { track: 'card-music', at: 90_000 } },
      () => {},
    );
    const track = state.timeline.audio.find((t) => t.id === 'card-music')!;
    expect(track.clips.some((clip) => clip.kind === 'media' && clip.start === 90_000)).toBe(true);
  });

  describe('the card that ends the video', () => {
    const card = (state: ReturnType<typeof newState>) =>
      state.timeline.video
        .flatMap((track) => track.clips)
        .find((clip): clip is SceneClip => clip.id === 'results')!;

    it('is lengthened with the placing, with a notice that can keep its length', async () => {
      const state = newState(project(), FACTS);
      const end = timelineEnd(state.timeline);
      toasts.length = 0;
      let fitted = 0;
      const options = {
        ...OPTIONS,
        playhead: end + 1000,
        params: { ...PARAMS, extendEndCard: true },
        fit: () => fitted++,
      };
      await addAndReport(state, { kind: 'file', sha256: PICTURE }, options, () => {});
      expect(timelineEnd(state.timeline)).toBeCloseTo(end + 6000, 6);
      expect(card(state).duration).toBeCloseTo(9000 + 6000, 6);
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.message).toContain('the results card now lasts until');
      expect(toasts[0]!.actions.map((action) => action.label)).toEqual(['Keep card length', 'Fit']);
      toasts[0]!.actions[1]!.run();
      expect(fitted).toBe(1);
      // Keep card length: the same placing without the card following, still one step.
      toasts[0]!.actions[0]!.run();
      await vi.waitFor(() => expect(timelineEnd(state.timeline)).toBeCloseTo(end + 6000, 6));
      expect(card(state).duration).toBe(9000);
      expect(state.layout.elements.filter((e) => e.options.file === PICTURE)).toHaveLength(1);
      expect(state.undo()).not.toBeNull();
      expect(state.layout.elements.some((e) => e.options.file === PICTURE)).toBe(false);
      expect(state.undoLabel).toBeNull();
    });

    it('does not ask about a long video again when Keep card length puts it again', async () => {
      shapes.set(VIDEO, { width: 16, height: 9, durationMs: 2 * 3_600_000, soundTracks: 0 });
      const state = newState(project(), FACTS);
      const end = timelineEnd(state.timeline);
      toasts.length = 0;
      const asked: LongQuestion[] = [];
      const ask = vi.fn(async (question: LongQuestion) => {
        asked.push(question);
        return { choice: 'all', remember: false } as const;
      });
      await addAndReport(
        state,
        { kind: 'file', sha256: VIDEO },
        {
          ...OPTIONS,
          playhead: end - 2000,
          params: { ...PARAMS, extendEndCard: true },
          long: { prefs: () => DEFAULT_MEDIA_PREFS.longVideo, ask, remember: () => {} },
        },
        () => {},
      );
      expect(ask).toHaveBeenCalledTimes(1);
      expect(card(state).duration).toBeGreaterThan(3_600_000);
      toasts[0]!.actions[0]!.run();
      await vi.waitFor(() => expect(timelineEnd(state.timeline)).toBeGreaterThan(3_600_000));
      // The same file, as long as it was, with the card as it was; the question was not asked again.
      expect(card(state).duration).toBe(9000);
      expect(ask).toHaveBeenCalledTimes(1);
      expect(timelineEnd(state.timeline)).toBeCloseTo(end - 2000 + 2 * 3_600_000, -1);
    });

    it('puts the first placing back when Keep card length cannot place the file again', async () => {
      const state = newState(project(), FACTS);
      const end = timelineEnd(state.timeline);
      toasts.length = 0;
      await addAndReport(
        state,
        { kind: 'file', sha256: PICTURE },
        { ...OPTIONS, playhead: end + 1000, params: { ...PARAMS, extendEndCard: true } },
        () => {},
      );
      const placed = state.committed.timeline;
      // The file is gone from the library when the second placing is tried.
      gone.add(PICTURE);
      try {
        toasts[0]!.actions[0]!.run();
        await new Promise((resolve) => setTimeout(resolve, 0));
      } finally {
        gone.delete(PICTURE);
      }
      expect(state.committed.timeline).toBe(placed);
      expect(toasts.at(-1)!.kind).toBe('error');
      expect(card(state).duration).toBeCloseTo(15_000, 6);
    });

    it('is left alone, without a notice, when the setting is off', async () => {
      const state = newState(project(), FACTS);
      const end = timelineEnd(state.timeline);
      toasts.length = 0;
      await addAndReport(
        state,
        { kind: 'file', sha256: PICTURE },
        { ...OPTIONS, playhead: end + 1000 },
        () => {},
      );
      expect(card(state).duration).toBe(9000);
      expect(toasts).toEqual([]);
    });

    it('does not offer Keep card length once something else was done after the placing', async () => {
      const state = newState(project(), FACTS);
      const end = timelineEnd(state.timeline);
      toasts.length = 0;
      await addAndReport(
        state,
        { kind: 'file', sha256: PICTURE },
        { ...OPTIONS, playhead: end + 1000, params: { ...PARAMS, extendEndCard: true } },
        () => {},
      );
      await addAndReport(state, { kind: 'file', sha256: OTHER }, OPTIONS, () => {});
      toasts[0]!.actions[0]!.run();
      await new Promise((resolve) => setTimeout(resolve, 0));
      // Nothing was undone: the card is as long as the placing made it.
      expect(card(state).duration).toBeCloseTo(15_000, 6);
    });
  });

  describe('a long video', () => {
    const HOUR = 3_600_000;
    const clipOf = (state: ReturnType<typeof newState>) =>
      state.timeline.video
        .flatMap((track) => track.clips)
        .find(
          (clip): clip is ElementClip =>
            clip.kind === 'element' && clip.elementId === elementOf(state),
        )!;
    const elementOf = (state: ReturnType<typeof newState>) =>
      state.layout.elements.find((e) => e.options.file === VIDEO)!.id;
    const asking = (answer: LongAnswer, asked: LongQuestion[] = []) => ({
      prefs: () => DEFAULT_MEDIA_PREFS.longVideo,
      ask: async (question: LongQuestion) => {
        asked.push(question);
        return answer;
      },
      remember: vi.fn(),
    });

    it('is cut where the video ends when the user says so', async () => {
      shapes.set(VIDEO, { width: 16, height: 9, durationMs: 2 * HOUR, soundTracks: 0 });
      const state = newState(project(), FACTS);
      const end = timelineEnd(state.timeline);
      const asked: LongQuestion[] = [];
      await addAndReport(
        state,
        { kind: 'file', sha256: VIDEO },
        { ...OPTIONS, playhead: 20_000, long: asking({ choice: 'trim', remember: false }, asked) },
        () => {},
      );
      expect(asked).toHaveLength(1);
      expect(asked[0]).toMatchObject({ name: 'clip.mp4', end });
      expect(asked[0]!.length).toBeCloseTo(2 * HOUR, 3);
      const clip = clipOf(state);
      expect(clip.start + clip.duration).toBeCloseTo(end, 6);
      // The project did not get longer, and the card was not touched.
      expect(timelineEnd(state.timeline)).toBeCloseTo(end, 6);
    });

    it('is placed whole when the user says so, up to the longest video, and the card follows', async () => {
      shapes.set(VIDEO, { width: 16, height: 9, durationMs: 2 * HOUR, soundTracks: 0 });
      const state = newState(project(), FACTS);
      await addAndReport(
        state,
        { kind: 'file', sha256: VIDEO },
        {
          ...OPTIONS,
          playhead: 20_000,
          params: { ...PARAMS, extendEndCard: true },
          long: asking({ choice: 'all', remember: false }),
        },
        () => {},
      );
      expect(clipOf(state).duration).toBeCloseTo(2 * HOUR, -1);
      expect(timelineEnd(state.timeline)).toBeCloseTo(20_000 + 2 * HOUR, -1);
    });

    it('keeps what was changed while the question was open', async () => {
      shapes.set(VIDEO, { width: 16, height: 9, durationMs: 2 * HOUR, soundTracks: 0 });
      const state = newState(project(), FACTS);
      let answer!: (value: LongAnswer) => void;
      const long = {
        prefs: () => DEFAULT_MEDIA_PREFS.longVideo,
        ask: () => new Promise<LongAnswer>((resolve) => (answer = resolve)),
        remember: vi.fn(),
      };
      const placing = addAndReport(
        state,
        { kind: 'file', sha256: VIDEO },
        { ...OPTIONS, long },
        () => {},
      );
      await vi.waitFor(() => expect(answer).toBeDefined());
      // A text is added to the layout while the dialog is open.
      await addAndReport(state, { kind: 'custom', type: 'text' }, OPTIONS, () => {});
      const text = state.layout.elements.find(
        (e) => e.type === 'text' && e.id.startsWith('custom-'),
      )!;
      answer({ choice: 'trim', remember: false });
      await placing;
      expect(state.layout.elements.some((e) => e.id === text.id)).toBe(true);
      expect(state.layout.elements.some((e) => e.options.file === VIDEO)).toBe(true);
    });

    it('places nothing, and says nothing, when the user cancels', async () => {
      shapes.set(VIDEO, { width: 16, height: 9, durationMs: 2 * HOUR, soundTracks: 0 });
      const state = newState(project(), FACTS);
      const told: string[] = [];
      toasts.length = 0;
      await addAndReport(
        state,
        { kind: 'file', sha256: VIDEO },
        { ...OPTIONS, long: asking({ choice: 'cancel' }) },
        (problem) => told.push(problem),
      );
      expect(told).toEqual([]);
      expect(toasts).toEqual([]);
      expect(state.undoLabel).toBeNull();
      expect(state.layout.elements.some((e) => e.options.file === VIDEO)).toBe(false);
      expect(state.project.media).toEqual([]);
    });

    it('is not asked about when it is a short one', async () => {
      shapes.set(VIDEO, { width: 16, height: 9, durationMs: 10 * 60_000, soundTracks: 0 });
      const state = newState(project(), FACTS);
      await addAndReport(state, { kind: 'file', sha256: VIDEO }, OPTIONS, () => {});
      expect(clipOf(state).duration).toBeCloseTo(10 * 60_000, -1);
    });
  });

  it('lists a sound file too, as one step with its clip', async () => {
    const state = newState(project(), FACTS);
    const told: string[] = [];
    await addAndReport(state, { kind: 'file', sha256: SOUND }, OPTIONS, (p) => told.push(p));
    expect(told).toEqual([]);
    expect(state.project.media).toEqual([{ sha256: SOUND, type: 'wav', name: 'voice.wav' }]);
    expect(
      state.timeline.audio.some((track) =>
        track.clips.some(
          (clip) =>
            clip.kind === 'media' &&
            clip.source.kind === 'asset' &&
            clip.source.asset.sha256 === SOUND,
        ),
      ),
    ).toBe(true);
    expect(state.undo()).not.toBeNull();
    expect(state.project.media).toEqual([]);
    expect(state.undoLabel).toBeNull();
  });

  it('lists a file once, however often it is added', async () => {
    const state = newState(project(), FACTS);
    await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, () => {});
    await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, () => {});
    expect(state.project.media.map((asset) => asset.sha256)).toEqual([PICTURE]);
    expect(state.layout.elements.filter((e) => e.options.file === PICTURE)).toHaveLength(2);
  });

  it('keeps the order files came in', async () => {
    const state = newState(project(), FACTS);
    await addAndReport(state, { kind: 'file', sha256: OTHER }, OPTIONS, () => {});
    await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, () => {});
    expect(state.project.media.map((asset) => asset.sha256)).toEqual([OTHER, PICTURE]);
  });

  it('puts an element dropped on a track on that track at the time it was dropped, as one step', async () => {
    const state = newState(project(), FACTS);
    state.edit({
      op: 'addTrack',
      kind: 'video',
      index: state.timeline.video.length,
      group: null,
    });
    const track = state.timeline.video.at(-1)!;
    const before = state.undoLabel;
    await addAndReport(
      state,
      { kind: 'custom', type: 'text' },
      { ...OPTIONS, drop: { track: track.id, at: 4000 } },
      () => {},
    );
    const dropped = state.timeline.video.find((entry) => entry.id === track.id)!;
    expect(dropped.clips).toHaveLength(1);
    expect(dropped.clips[0]!.start).toBeCloseTo(4000, 0);
    // The track the element was first put on is gone with the move; one undo takes it all back.
    expect(state.undo()).not.toBeNull();
    expect(state.layout.elements.some((e) => e.id.startsWith('custom-'))).toBe(false);
    expect(state.undoLabel).toBe(before);
  });

  it('does not list an element that is no file', async () => {
    const state = newState(project(), FACTS);
    await addAndReport(state, { kind: 'custom', type: 'text' }, OPTIONS, () => {});
    expect(state.project.media).toEqual([]);
  });

  it('tells, and changes nothing, when the media list is full', async () => {
    const full = Array.from({ length: MAX_ASSETS }, (_, n) => ({
      sha256: n.toString(16).padStart(64, '0'),
      type: 'png' as const,
      name: 'f.png',
    }));
    const state = newState(project(full), FACTS);
    const told: string[] = [];
    await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, (p) => told.push(p));
    expect(told).toEqual([`A project lists at most ${MAX_ASSETS} files.`]);
    expect(state.project.media).toEqual(full);
    expect(state.undoLabel).toBeNull();
  });
});
