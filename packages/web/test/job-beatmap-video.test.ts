/**
 * The beatmap's video in the new project of an export job (the command line's): the project comes
 * out as the studio's new project does, whatever the beatmap holds (a video, a storyboard, both,
 * neither) and whichever layout preset the project is made with; and a video that cannot be used
 * leaves the project as it was, with the studio's own words as the note.
 */
import { builtinSceneChoices, builtinSceneLooks } from '@ord/core';
import type { AssetInfo, BeatmapSetManifest } from '@ord/core';
import { buildEditTimeline, DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { EditTimeline, TimelineRules } from '@ord/core/edit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { playfieldSeed } from '../src/prefs/gameplay-look.ts';
import { FACTS, newState } from './project-fixtures.ts';
import type { StudioProject } from '../src/project/project.ts';

const VIDEO = 'd'.repeat(64);
const ASSET: AssetInfo = {
  sha256: VIDEO,
  type: 'mp4',
  name: 'video.mp4',
  bytes: 1,
  durationMs: 6000,
  lastUsedMs: 0,
};

const calls: { channel: string; request: unknown }[] = [];
let inspection: Record<string, unknown> = {};
/** What the import ends with: the asset, an error, or never (a stuck job). */
let ending: 'asset' | 'error' | 'never' = 'asset';
let running: { jobId: string; name: string }[] = [];
let changeListeners: (() => void)[] = [];

vi.mock('../src/ipc.ts', () => ({
  call: async (channel: string, request: unknown) => {
    calls.push({ channel, request });
    if (channel === 'media.inspectSetFile') return { token: 't'.repeat(32), ...inspection };
    if (channel === 'media.import')
      return { jobs: [{ token: 't'.repeat(32), jobId: 'j'.repeat(32) }] };
    if (channel === 'media.cancelImport') return null;
    throw new Error(`unexpected ${channel}`);
  },
}));
vi.mock('../src/studio/media/import/import-jobs.ts', () => ({
  trackImport: (
    job: { name: string; jobId: string },
    onEnd: (end: { job: unknown; asset: AssetInfo | null; error: unknown }) => void,
  ) => {
    running = [{ jobId: job.jobId, name: job.name }];
    if (ending === 'never') return;
    queueMicrotask(() =>
      onEnd(
        ending === 'asset'
          ? { job, asset: ASSET, error: null }
          : { job, asset: null, error: { message: 'the conversion failed' } },
      ),
    );
  },
  runningImports: () => running,
  cancelImport: async (jobId: string) => {
    calls.push({ channel: 'media.cancelImport', request: jobId });
  },
  onImportsChanged: (listener: () => void) => {
    changeListeners.push(listener);
    return () => {
      changeListeners = changeListeners.filter((other) => other !== listener);
    };
  },
}));
vi.mock('../src/assets/asset-catalogue.ts', () => ({
  mediaLengths: () => new Map(),
  rememberAsset: () => {},
  hasAsset: () => true,
}));
vi.mock('../src/assets/media-shape.ts', () => ({
  mediaShape: async () => ({ width: 1280, height: 720, durationMs: 6000, soundTracks: 2 }),
}));

const { timelineWithBeatmapVideo } = await import('../src/export/job-beatmap-video.ts');
const { addBeatmapVideoToNewProject } = await import('../src/play/new-project-video.ts');
const { addStoryboardToNewProject } = await import('../src/play/new-project-storyboard.ts');
const { timelineWithStoryboard } = await import('../src/project/new-project-media.ts');

/** The set holds a file for each name (the import of a file is remembered by its URL: a test takes a new one). */
const MANIFEST: BeatmapSetManifest = {
  id: 'imported:set1',
  files: Object.fromEntries(
    Array.from({ length: 20 }, (_, index) => [`video/clip${index}.avi`, `Video/Clip${index}.avi`]),
  ),
};
let fileNumber = 0;
/** A video event of a file this test has not imported before. */
const freshClip = () => ({ filename: `video/clip${fileNumber++}.avi`, offset: 500 });
const parsedWith = (video: { filename: string; offset: number } | null) =>
  ({
    events: { background: null, breaks: [], video },
    metadata: { artist: 'Artist', title: 'Title', version: 'Hard' },
  }) as never;
const prefsWith = (beatmapVideo: boolean): Prefs => ({
  ...DEFAULT_PREFS,
  playback: { ...DEFAULT_PREFS.playback, beatmapVideo, beatmapStoryboard: true },
});
const CLIP = freshClip();

/** Rules of a layout preset: longer cards than the program's. */
const PRESET_RULES: TimelineRules = {
  ...DEFAULT_TIMELINE_RULES,
  intro: {
    ...DEFAULT_TIMELINE_RULES.intro,
    playerCard: { enabled: true, duration: 7000 },
    beatmapCard: { enabled: true, duration: 6000 },
  },
};

function projectOf(timeline: EditTimeline): StudioProject {
  return {
    scenes: builtinSceneLooks(),
    timeline,
    inOut: { in: null, out: null },
    loudness: null,
    skipIntro: false,
    auto: null,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  } as StudioProject;
}

/** A time line without ids: two projects made the same differ in nothing else. */
function withoutIds(timeline: EditTimeline): unknown {
  return JSON.parse(JSON.stringify(timeline, (key, value: unknown) => (key === 'id' ? 0 : value)));
}

beforeEach(() => {
  calls.length = 0;
  inspection = { outcome: 'convert', conversion: { label: 'AVI → H.264 MP4' } };
  ending = 'asset';
  running = [];
  changeListeners = [];
});
afterEach(() => {
  vi.useRealTimers();
});

const CASES = [
  { name: 'a video and a storyboard', video: CLIP, storyboard: true },
  { name: 'only a video', video: CLIP, storyboard: false },
  { name: 'only a storyboard', video: null, storyboard: true },
  { name: 'neither', video: null, storyboard: false },
];

describe.each([
  { preset: 'no layout preset', rules: DEFAULT_TIMELINE_RULES },
  { preset: 'a layout preset’s rules', rules: PRESET_RULES },
])('a new project made with $preset', ({ rules }) => {
  it.each(CASES)(
    'has the same time line from the studio and from a job: $name',
    async ({ video, storyboard }) => {
      const facts = { ...FACTS, hasStoryboard: storyboard };
      const make = () =>
        buildEditTimeline({
          cards: builtinSceneChoices(),
          rules,
          tracks: DEFAULT_PRESET_TRACKS,
          facts,
          seed: playfieldSeed(DEFAULT_PREFS),
        });
      const data = {
        parsed: parsedWith(video),
        manifest: MANIFEST,
        storyboard: storyboard ? ({} as never) : null,
      };
      const prefs = prefsWith(true);

      // The studio's new project: the storyboard at once, the video when it is in the library.
      const state = newState(projectOf(make()), facts);
      addStoryboardToNewProject({
        state,
        data,
        prefs: () => prefs,
        layoutPresets: { find: () => null },
      });
      await addBeatmapVideoToNewProject({
        state,
        data,
        prefs: () => prefs,
        layoutPresets: { find: () => null },
        gone: () => false,
        toast: () => {},
      });

      // A job's: the same two, in the same order.
      const context = newState(projectOf(make()), facts).editContext();
      let project = projectOf(make());
      const board = timelineWithStoryboard({
        project,
        data,
        prefs,
        rulesBase: rules,
        context,
      });
      if (board !== null) project = { ...project, timeline: board.timeline };
      const made = await timelineWithBeatmapVideo({
        project,
        data,
        prefs,
        rulesBase: rules,
        context,
      });

      expect(made.note).toBeNull();
      expect(withoutIds(made.timeline)).toEqual(withoutIds(state.committed.timeline));
      expect(made.media).toEqual(state.committed.media);
      // The cases that have a video really have its clip (a comparison of two empties proves nothing).
      const clips = made.timeline.video
        .filter((track) => track.name === 'Beatmap video')
        .flatMap((track) => track.clips);
      expect(clips).toHaveLength(video === null ? 0 : 1);
      if (video !== null) expect(made.media.map((asset) => asset.sha256)).toEqual([VIDEO]);
    },
  );
});

describe('a video that cannot be used', () => {
  const start = (video: { filename: string; offset: number } | null, prefs = prefsWith(true)) => {
    const state = newState(projectOf(buildNewTimeline()));
    return {
      project: state.committed,
      data: { parsed: parsedWith(video), manifest: MANIFEST },
      prefs,
      rulesBase: DEFAULT_TIMELINE_RULES,
      context: state.editContext(),
      stallMs: 1000,
    };
  };
  function buildNewTimeline(): EditTimeline {
    return buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: FACTS,
      seed: playfieldSeed(DEFAULT_PREFS),
    });
  }

  /** The project is as it was and the note is the studio's toast for the same case. */
  async function expectLeftOut(
    given: ReturnType<typeof start>,
    note: RegExp,
  ): Promise<string | null> {
    const made = await timelineWithBeatmapVideo(given);
    expect(made.timeline).toBe(given.project.timeline);
    expect(made.media).toEqual([]);
    expect(made.note).toMatch(note);
    return made.note;
  }

  it('is a file the set does not hold: said as the studio says it', async () => {
    const given = start({ filename: 'gone.mp4', offset: 0 });
    const note = await expectLeftOut(given, /gone\.mp4.*missing/);
    const toasts: string[] = [];
    const state = newState(projectOf(buildNewTimeline()));
    await addBeatmapVideoToNewProject({
      state,
      data: given.data,
      prefs: () => given.prefs,
      layoutPresets: { find: () => null },
      gone: () => false,
      toast: (message) => toasts.push(message),
    });
    expect(toasts).toEqual([note]);
  });

  it('is a video ffmpeg is needed for, without ffmpeg: said as the studio says it', async () => {
    inspection = { outcome: 'blocked', blockedBy: 'noFfmpeg' };
    const given = start(freshClip());
    const note = await expectLeftOut(given, /ffmpeg is needed/);
    const toasts: string[] = [];
    await addBeatmapVideoToNewProject({
      state: newState(projectOf(buildNewTimeline())),
      data: given.data,
      prefs: () => given.prefs,
      layoutPresets: { find: () => null },
      gone: () => false,
      toast: (message) => toasts.push(message),
    });
    expect(toasts).toEqual([note]);
  });

  it('is a file the import refuses, or that cannot be converted', async () => {
    inspection = { outcome: 'refused', refusal: 'it has no picture' };
    await expectLeftOut(start(freshClip()), /could not be used: it has no picture/);
    inspection = { outcome: 'blocked', blockedBy: 'unsupported' };
    await expectLeftOut(start(freshClip()), /ffmpeg cannot convert it/);
  });

  it('is a conversion that failed', async () => {
    ending = 'error';
    await expectLeftOut(start(freshClip()), /could not be used: the conversion failed/);
  });

  it('is a video that lies outside the play', async () => {
    await expectLeftOut(
      start({ ...freshClip(), offset: 400_000 }),
      /not put on the timeline: it does not overlap the play/,
    );
  });

  it('is an import that stands still: given up after the stall time, and cancelled', async () => {
    vi.useFakeTimers();
    ending = 'never';
    const given = start(freshClip());
    const waiting = timelineWithBeatmapVideo(given);
    await vi.advanceTimersByTimeAsync(900);
    expect(calls.map((call) => call.channel)).not.toContain('media.cancelImport');
    await vi.advanceTimersByTimeAsync(200);
    const made = await waiting;
    expect(made.note).toMatch(/could not be used: preparing it made no progress for 1 seconds/);
    expect(made.timeline).toBe(given.project.timeline);
    expect(calls.filter((call) => call.channel === 'media.cancelImport')).toHaveLength(1);
    expect(changeListeners).toEqual([]);
  });

  it('is not stuck while the import moves on, however long it takes', async () => {
    vi.useFakeTimers();
    ending = 'never';
    const given = start(freshClip());
    const waiting = timelineWithBeatmapVideo(given);
    // Five times the stall time, with progress every 600 ms.
    for (let step = 0; step < 8; step++) {
      await vi.advanceTimersByTimeAsync(600);
      for (const listener of changeListeners) listener();
    }
    expect(calls.map((call) => call.channel)).not.toContain('media.cancelImport');
    // Once nothing moves for the stall time it is given up.
    await vi.advanceTimersByTimeAsync(1100);
    expect((await waiting).note).toMatch(/no progress/);
  });
});

describe('the setting off', () => {
  it('imports nothing and leaves the project as it is', async () => {
    const state = newState(
      projectOf(
        buildEditTimeline({
          cards: builtinSceneChoices(),
          rules: DEFAULT_TIMELINE_RULES,
          tracks: DEFAULT_PRESET_TRACKS,
          facts: FACTS,
          seed: playfieldSeed(DEFAULT_PREFS),
        }),
      ),
    );
    const made = await timelineWithBeatmapVideo({
      project: state.committed,
      data: { parsed: parsedWith(freshClip()), manifest: MANIFEST },
      prefs: prefsWith(false),
      rulesBase: DEFAULT_TIMELINE_RULES,
      context: state.editContext(),
    });
    expect(made).toEqual({ timeline: state.committed.timeline, media: [], note: null });
    expect(calls).toEqual([]);
  });
});
