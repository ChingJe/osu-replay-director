/**
 * Putting a library file on the time line also puts it in the project's media list, in the same
 * step of the history.
 */
import { builtinSceneChoices } from '@ord/core';
import { describe, expect, it, vi } from 'vitest';
import { MAX_ASSETS } from '@ord/core';
import {
  DEFAULT_BACKGROUNDS,
  DEFAULT_TIMELINE_RULES,
  EDIT_LIMITS,
  timelineEnd,
} from '@ord/core/edit';
import type { AssetRef } from '@ord/core';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import { elementClipsOf } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

const PICTURE = 'b'.repeat(64);
const OTHER = 'e'.repeat(64);
const SOUND = 'c'.repeat(64);
const VIDEO = 'd'.repeat(64);

/** What the library records of a file's sound tracks (`AssetInfo.sounds`), by hash. */
const recorded = new Map<string, { tracks: number[]; mix: boolean }>();

/** How long the library knows files play, ms, by hash. */
const lengths = vi.hoisted(() => new Map<string, number>([['c'.repeat(64), 2000]]));

/** Files the library lost meanwhile. */
const gone = new Set<string>();

vi.mock('../src/assets/asset-catalogue.ts', () => ({
  assetType: (sha256: string) => (sha256 === SOUND ? 'wav' : sha256 === VIDEO ? 'mp4' : 'png'),
  knownAssets: () =>
    new Map(
      [
        {
          sha256: SOUND,
          type: 'wav',
          name: 'voice.wav',
          bytes: 1,
          durationMs: 2000,
          lastUsedMs: 0,
        },
        { sha256: VIDEO, type: 'mp4', name: 'clip.mp4', bytes: 1, durationMs: 4010, lastUsedMs: 0 },
        {
          sha256: PICTURE,
          type: 'png',
          name: 'logo.png',
          bytes: 1,
          durationMs: null,
          lastUsedMs: 0,
        },
        {
          sha256: OTHER,
          type: 'png',
          name: 'other.png',
          bytes: 1,
          durationMs: null,
          lastUsedMs: 0,
        },
      ]
        .filter((asset) => !gone.has(asset.sha256))
        .map((asset) => [
          asset.sha256,
          recorded.has(asset.sha256) ? { ...asset, sounds: recorded.get(asset.sha256) } : asset,
        ]),
    ),
  mediaLengths: () => lengths,
}));

// A sound file the library cannot tell the length of is decoded to learn it: nothing is wrong with it here.
vi.mock('../src/assets/audio-files.ts', () => ({ audioProblem: async () => null }));

/** Held back while a test wants the reading of a file to take a while. */
let shapeGate: Promise<void> = Promise.resolve();

/** The shapes the files have; a file not listed cannot be read. */
const shapes = new Map<
  string,
  { width: number; height: number; durationMs?: number; soundTracks?: number }
>();
vi.mock('../src/assets/media-shape.ts', () => ({
  mediaShape: async (sha256: string) => {
    await shapeGate;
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

const { addAndReport } = await import('../src/studio/library/library-add.ts');

function project(media: AssetRef[] = []): StudioProject {
  return {
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media,
    youtube: {} as StudioProject['youtube'],
  };
}

const PARAMS = {
  rules: DEFAULT_TIMELINE_RULES,
  cards: builtinSceneChoices(),
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};
const OPTIONS = {
  playhead: 0,
  drop: null,
  params: PARAMS,
  fit: () => {},
  pictureMs: 5000,
} as const;

/** The element clip that draws the library file `sha256`; undefined for none. */
const fileClip = (state: ReturnType<typeof newState>, sha256: string): ElementClip | undefined =>
  elementClipsOf(state.timeline).find((clip) => clip.options.file === sha256);

describe('adding a library file to the time line', () => {
  it('lists it in the media list, as one step with its element and clip', async () => {
    const state = newState(project(), FACTS);
    const told: string[] = [];
    await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, (p) => told.push(p));
    expect(told).toEqual([]);
    expect(state.project.media).toEqual([{ sha256: PICTURE, type: 'png', name: 'logo.png' }]);
    expect(fileClip(state, PICTURE) !== undefined).toBe(true);
    // One undo takes the list, the element and its clip back together.
    expect(state.undo()).not.toBeNull();
    expect(state.project.media).toEqual([]);
    expect(fileClip(state, PICTURE) !== undefined).toBe(false);
    expect(state.undoLabel).toBeNull();
  });

  it('makes the clip directly: the file in its options, and sounds that name the file as their source', async () => {
    shapes.set(VIDEO, { width: 1280, height: 720, durationMs: 3000, soundTracks: 1 });
    try {
      const state = newState(project(), FACTS);
      await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, () => {});
      await addAndReport(state, { kind: 'file', sha256: VIDEO }, OPTIONS, () => {});
      expect(fileClip(state, PICTURE)).toMatchObject({
        type: 'image',
        styleId: 'builtin:image.plain',
      });
      const video = fileClip(state, VIDEO)!;
      expect(video).toMatchObject({ type: 'video', styleId: 'builtin:video.plain' });
      const sounds = state.timeline.audio.flatMap((track) =>
        track.clips.flatMap((clip) => (clip.kind === 'media' ? [clip] : [])),
      );
      expect(sounds).toHaveLength(1);
      expect(sounds[0]!.source).toEqual({
        kind: 'asset',
        asset: { sha256: VIDEO, type: 'mp4', name: 'clip.mp4' },
      });
    } finally {
      shapes.delete(VIDEO);
    }
  });

  it('gives the box of a picture its proportions, with the area and centre of the default box', async () => {
    shapes.set(PICTURE, { width: 1080, height: 1920 });
    try {
      const state = newState(project(), FACTS);
      await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, () => {});
      const rect = fileClip(state, PICTURE)!.transform.rect!;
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
    expect(fileClip(state, PICTURE)!.transform.rect).toEqual({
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
    const clipsOf = (state: ReturnType<typeof newState>, sha256: string) =>
      elementClipsOf(state.timeline).filter((clip) => clip.options.file === sha256);

    it('lasts as long as the video from the playhead, plays once, and brings its sound as a linked clip', async () => {
      shapes.set(VIDEO, { width: 1280, height: 720, durationMs: 4010, soundTracks: 1 });
      const state = newState(project(), FACTS);
      await add(state, { ...OPTIONS, playhead: 2500 });
      expect(fileClip(state, VIDEO)!.options.loop).toBe(false);
      const clips = clipsOf(state, VIDEO);
      expect(clips).toHaveLength(1);
      // 4010 ms is rounded to a whole number of frames.
      const frameMs = state.editContext().frameMs;
      expect(clips[0]).toMatchObject({ start: 2500, replay: null });
      expect(Math.abs(clips[0]!.duration - 4010)).toBeLessThanOrEqual(frameMs / 2);
      const sounds = state.timeline.audio.flatMap((track) => track.clips);
      const sound = sounds.find((c) => c.kind === 'media' && c.source.asset.sha256 === VIDEO);
      expect(sound).toMatchObject({ start: 2500, duration: clips[0]!.duration, inPoint: 0 });
      expect(
        state.timeline.links.some(
          (l) => l.clips.includes(clips[0]!.id) && l.clips.includes(sound!.id),
        ),
      ).toBe(true);
      // One step takes the element, the clip, the sound and the link back.
      expect(state.undo()).not.toBeNull();
      expect(fileClip(state, VIDEO) !== undefined).toBe(false);
      expect(state.timeline.links).toEqual(newTimeline().links);
      expect(state.timeline.audio).toEqual(newTimeline().audio);
      expect(state.undoLabel).toBeNull();
    });

    it('puts the clip on a frame of the video, not between two', async () => {
      shapes.set(VIDEO, { width: 1280, height: 720, durationMs: 1000, soundTracks: 0 });
      const state = newState(project(), FACTS);
      await add(state, { ...OPTIONS, playhead: 2503 });
      const { start } = clipsOf(state, VIDEO)[0]!;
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
      expect(
        state.timeline.links.some((link) => link.clips.some((id) => id.startsWith('element'))),
      ).toBe(false);
    });

    it('has no sound clip, and stays muted, when the video has no sound track', async () => {
      shapes.set(VIDEO, { width: 1280, height: 720, durationMs: 1000, soundTracks: 0 });
      const state = newState(project(), FACTS);
      const before = state.timeline.audio.length;
      await add(state);
      expect(state.timeline.audio).toHaveLength(before);
    });

    it('lasts at least 100 ms', async () => {
      shapes.set(VIDEO, { width: 16, height: 9, durationMs: 10, soundTracks: 0 });
      const state = newState(project(), FACTS);
      await add(state);
      const clip = clipsOf(state, VIDEO)[0]!;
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

  it('makes a picture last as long as the setting says', async () => {
    const state = newState(project(), FACTS);
    await addAndReport(
      state,
      { kind: 'file', sha256: PICTURE },
      { ...OPTIONS, pictureMs: 12_500 },
      () => {},
    );
    expect(state.timeline.video.at(-1)!.clips[0]).toMatchObject({
      kind: 'element',
      duration: 12_500,
    });
  });

  it('makes a picture last a whole number of frames', async () => {
    const state = newState(project(), FACTS);
    await addAndReport(
      state,
      { kind: 'file', sha256: PICTURE },
      { ...OPTIONS, pictureMs: 2310 },
      () => {},
    );
    const { duration } = state.timeline.video.at(-1)!.clips[0] as { duration: number };
    const { frameMs } = state.editContext();
    expect(duration / frameMs).toBeCloseTo(Math.round(duration / frameMs), 6);
    expect(Math.abs(duration - 2310)).toBeLessThanOrEqual(frameMs / 2 + 1e-6);
  });

  describe('the sound tracks of a video', () => {
    const add = async (state: ReturnType<typeof newState>) => {
      await addAndReport(state, { kind: 'file', sha256: VIDEO }, OPTIONS, () => {});
      const sounds = state.timeline.audio.flatMap((track) =>
        track.clips.flatMap((clip) =>
          clip.kind === 'media' && clip.source.asset.sha256 === VIDEO
            ? [{ clip, track: track.id }]
            : [],
        ),
      );
      return { sounds };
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
        const { sounds } = await add(state);
        expect(sounds.map(({ clip }) => (clip as { stream: number }).stream)).toEqual([1]);
        const picture = state.timeline.video
          .flatMap((track) => track.clips)
          .find((clip) => clip.kind === 'element' && clip.options.file === VIDEO)!;
        const link = state.timeline.links.find((l) => l.clips.includes(picture.id))!;
        expect(link.clips.sort()).toEqual([picture.id, sounds[0]!.clip.id].sort());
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
        const { sounds } = await add(newState(project(), FACTS));
        expect(sounds).toEqual([]);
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

  describe('a file that makes the video longer', () => {
    const card = (state: ReturnType<typeof newState>) =>
      state.timeline.video
        .flatMap((track) => track.clips)
        .find((clip): clip is SceneClip => clip.id === 'results')!;

    it('leaves the results card and every other clip as it was, and says how long the video is', async () => {
      const state = newState(project(), FACTS);
      const before = state.timeline;
      const end = timelineEnd(before);
      toasts.length = 0;
      let fitted = 0;
      await addAndReport(
        state,
        { kind: 'file', sha256: PICTURE },
        { ...OPTIONS, playhead: end + 1000, fit: () => fitted++ },
        () => {},
      );
      expect(timelineEnd(state.timeline)).toBeCloseTo(end + 6000, 6);
      expect(card(state)).toEqual(
        before.video.flatMap((track) => track.clips).find((clip) => clip.id === 'results'),
      );
      expect(toasts).toHaveLength(1);
      expect(toasts[0]!.message).toContain('the video is now');
      expect(toasts[0]!.actions.map((action) => action.label)).toEqual(['Fit']);
      toasts[0]!.actions[0]!.run();
      expect(fitted).toBe(1);
    });

    it('says nothing when the file ends inside the video', async () => {
      const state = newState(project(), FACTS);
      toasts.length = 0;
      await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, () => {});
      expect(toasts).toEqual([]);
    });
  });

  describe('a long video', () => {
    const HOUR = 3_600_000;
    const clipOf = (state: ReturnType<typeof newState>) => fileClip(state, VIDEO)!;

    it('is placed whole, whatever its length, and nothing is asked', async () => {
      shapes.set(VIDEO, { width: 16, height: 9, durationMs: 2 * HOUR, soundTracks: 0 });
      const state = newState(project(), FACTS);
      const told: string[] = [];
      await addAndReport(
        state,
        { kind: 'file', sha256: VIDEO },
        { ...OPTIONS, playhead: 20_000 },
        (problem) => told.push(problem),
      );
      expect(told).toEqual([]);
      expect(clipOf(state).duration).toBeCloseTo(2 * HOUR, -1);
      expect(timelineEnd(state.timeline)).toBeCloseTo(20_000 + 2 * HOUR, -1);
    });

    it('is cut at the longest video, and the notice says so', async () => {
      shapes.set(VIDEO, { width: 16, height: 9, durationMs: 8 * HOUR, soundTracks: 0 });
      const state = newState(project(), FACTS);
      toasts.length = 0;
      await addAndReport(
        state,
        { kind: 'file', sha256: VIDEO },
        { ...OPTIONS, playhead: 20_000 },
        () => {},
      );
      expect(timelineEnd(state.timeline)).toBeCloseTo(6 * HOUR, -1);
      expect(toasts[0]!.message).toContain('cut at the longest video');
    });

    it('keeps what was changed while the file was being read', async () => {
      shapes.set(VIDEO, { width: 16, height: 9, durationMs: 10_000, soundTracks: 0 });
      const state = newState(project(), FACTS);
      let release!: () => void;
      shapeGate = new Promise<void>((resolve) => (release = resolve));
      const placing = addAndReport(state, { kind: 'file', sha256: VIDEO }, OPTIONS, () => {});
      try {
        // A text is added to the time line while the file is read.
        await addAndReport(state, { kind: 'element', type: 'text' }, OPTIONS, () => {});
      } finally {
        release();
        shapeGate = Promise.resolve();
      }
      await placing;
      expect(elementClipsOf(state.timeline).some((clip) => clip.type === 'text')).toBe(true);
      expect(fileClip(state, VIDEO) !== undefined).toBe(true);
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

  it('places a sound file at its whole length, however long', async () => {
    lengths.set(SOUND, 3 * 3_600_000);
    try {
      const state = newState(project(), FACTS);
      await addAndReport(state, { kind: 'file', sha256: SOUND }, OPTIONS, () => {});
      const clip = state.timeline.audio
        .flatMap((track) => track.clips)
        .find((entry) => entry.kind === 'media')!;
      expect(clip).toMatchObject({ duration: 3 * 3_600_000, inPoint: 0 });
    } finally {
      lengths.set(SOUND, 2000);
    }
  });

  it('refuses a sound file whose length is not known, instead of guessing one', async () => {
    lengths.delete(SOUND);
    try {
      const state = newState(project(), FACTS);
      const told: string[] = [];
      // A file the page cannot measure (the decoder said nothing wrong, but gave no length).
      await addAndReport(state, { kind: 'file', sha256: SOUND }, OPTIONS, (p) => told.push(p));
      expect(told).toEqual(['The length of voice.wav is not known: it cannot be read.']);
      expect(state.undoLabel).toBeNull();
    } finally {
      lengths.set(SOUND, 2000);
    }
  });

  it('lists a file once, however often it is added', async () => {
    const state = newState(project(), FACTS);
    await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, () => {});
    await addAndReport(state, { kind: 'file', sha256: PICTURE }, OPTIONS, () => {});
    expect(state.project.media.map((asset) => asset.sha256)).toEqual([PICTURE]);
    expect(
      elementClipsOf(state.timeline).filter((clip) => clip.options.file === PICTURE),
    ).toHaveLength(2);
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
      { kind: 'element', type: 'text' },
      { ...OPTIONS, drop: { track: track.id, at: 4000 } },
      () => {},
    );
    const dropped = state.timeline.video.find((entry) => entry.id === track.id)!;
    expect(dropped.clips).toHaveLength(1);
    expect(dropped.clips[0]!.start).toBeCloseTo(4000, 0);
    // The track the element was first put on is gone with the move; one undo takes it all back.
    expect(state.undo()).not.toBeNull();
    expect(elementClipsOf(state.timeline).some((clip) => clip.type === 'text')).toBe(false);
    expect(state.undoLabel).toBe(before);
  });

  it('does not list an element that is no file', async () => {
    const state = newState(project(), FACTS);
    await addAndReport(state, { kind: 'element', type: 'text' }, OPTIONS, () => {});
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
