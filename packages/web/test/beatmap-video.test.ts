/**
 * The beatmap's video in a project: finding its file in the set, putting it on the time line as
 * an ordinary clip on a track of its own (no sound, dimmed on the video itself), and a new
 * project taking it only when the setting says so.
 */
import { builtinSceneChoices } from '@ord/core';
import { describe, expect, it, vi } from 'vitest';
import type { AssetInfo, BeatmapSetManifest, IpcError } from '@ord/core';
import { DEFAULT_BACKGROUNDS, elementClipsOf } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { PlaceOptions } from '../src/studio/media/beatmap-video.ts';
import { newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';
import { quietFor } from '../../../test-support/timing.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';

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
let importError: IpcError | null = null;

vi.mock('../src/ipc.ts', () => ({
  call: async (channel: string, request: unknown) => {
    calls.push({ channel, request });
    if (channel === 'media.inspectSetFile') return { token: 't'.repeat(32), ...inspection };
    if (channel === 'media.import')
      return { jobs: [{ token: 't'.repeat(32), jobId: 'j'.repeat(32) }] };
    throw new Error(`unexpected ${channel}`);
  },
}));
vi.mock('../src/assets/import-jobs.ts', () => ({
  // The job ends at once, with the video in the library.
  trackImport: (
    job: { name: string },
    onEnd: (end: { job: unknown; asset: AssetInfo | null; error: IpcError | null }) => void,
  ) =>
    queueMicrotask(() =>
      onEnd({ job, asset: importError === null ? ASSET : null, error: importError }),
    ),
}));
vi.mock('../src/assets/asset-catalogue.ts', () => ({
  mediaLengths: () => new Map(),
  rememberAsset: () => {},
  hasAsset: () => true,
}));
/** Runs while the file is being looked at (the first wait of a placing). */
let whileLooking: (() => void) | null = null;
vi.mock('../src/assets/media-shape.ts', () => ({
  mediaShape: async () => {
    whileLooking?.();
    return { width: 1280, height: 720, durationMs: 6000, soundTracks: 2 };
  },
}));

const { LaterEdit } = await import('../src/project/later-edit.ts');
const { describeAdded } = await import('../src/assets/beatmap-video-result.ts');
const { beatmapVideoFile } = await import('../src/assets/beatmap-video-import.ts');
const { addBeatmapVideo, placeBeatmapVideo } = await import('../src/studio/media/beatmap-video.ts');
const { addBeatmapVideoToNewProject } = await import('../src/play/new-project-video.ts');

const PARAMS = {
  rules: LONG_INTRO_RULES,
  cards: builtinSceneChoices(),
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};
const HERE: PlaceOptions = { params: () => PARAMS, select: true };

function project(): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

const MANIFEST: BeatmapSetManifest = {
  id: 'imported:set1',
  files: {
    'video/clip.avi': 'Video/Clip.avi',
    'video/other.avi': 'Video/Other.avi',
    'video/third.avi': 'Video/Third.avi',
    'video/l1.avi': 'Video/L1.avi',
    'video/l2.avi': 'Video/L2.avi',
    'video/l3.avi': 'Video/L3.avi',
    'video/l4.avi': 'Video/L4.avi',
    'video/l5.avi': 'Video/L5.avi',
    'video/l6.avi': 'Video/L6.avi',
  },
};
const parsedWith = (video: { filename: string; offset: number } | null) =>
  ({
    events: { background: null, breaks: [], video },
    metadata: { artist: 'Artist', title: 'Title', version: 'Hard' },
  }) as never;

describe('the beatmap’s video file', () => {
  it('is none without a video event, missing when the set lacks the file, found by any case', () => {
    expect(beatmapVideoFile(parsedWith(null), MANIFEST)).toEqual({ kind: 'none' });
    expect(beatmapVideoFile(parsedWith({ filename: 'gone.mp4', offset: 0 }), MANIFEST)).toEqual({
      kind: 'missing',
      filename: 'gone.mp4',
    });
    expect(
      beatmapVideoFile(parsedWith({ filename: 'video/CLIP.avi', offset: -300 }), MANIFEST),
    ).toEqual({
      kind: 'found',
      url: 'ord://imported/songs/set1/Video/Clip.avi',
      filename: 'video/CLIP.avi',
      offsetMs: -300,
      origin: { title: 'Artist - Title [Hard]', source: 'imported' },
    });
  });
});

describe('putting the video on the time line', () => {
  it('makes an ordinary muted clip on the Beatmap video track above the background, as one step', async () => {
    const state = newState(project());
    const before = structuredClone(state.committed);
    // The play starts at beatmap time -1000, after the two cards of 5 s: video time 10,000.
    const result = await placeBeatmapVideo(new LaterEdit(state), ASSET, 0, HERE);
    expect(result).toEqual({ status: 'placed' });
    const names = state.timeline.video.map((track) => track.name);
    const at = state.timeline.video.findIndex((track) => track.beatmapVideo === true);
    expect(at).toBe(names.indexOf('Background') + 1);
    expect(names[at]).toBe('Beatmap video');
    const [clip] = state.timeline.video[at]!.clips;
    expect(clip).toMatchObject({ kind: 'element', start: 11_000, duration: 6000 });
    expect(clip).toMatchObject({
      type: 'video',
      name: 'Beatmap video',
      options: { file: VIDEO, fit: 'cover', dim: 70 },
      transform: { rect: { x: 0, y: 0, width: 1920, height: 1080 } },
    });
    // The sound of the video is not on the time line.
    expect(state.timeline.audio.flatMap((track) => track.clips)).toEqual(
      before.timeline.audio.flatMap((track) => track.clips),
    );
    expect(state.project.media.map((asset) => asset.sha256)).toEqual([VIDEO]);
    expect(state.undo()).toMatch(/^Add Video/);
    expect(state.committed).toEqual(before);
  });

  it('takes its dim from the background’s, on the video and not on its opacity', async () => {
    const state = newState(project());
    await placeBeatmapVideo(new LaterEdit(state), ASSET, 0, {
      ...HERE,
      params: () => ({ ...PARAMS, gameplayBackground: { dim: 0.4, blur: 0, colour: null } }),
    });
    const clip = elementClipsOf(state.timeline).find((entry) => entry.options.file === VIDEO)!;
    expect(clip.options.dim).toBe(40);
    expect(clip.transform.opacity.value).toBe(1);
  });

  it('puts nothing on the time line for a video that is outside the play', async () => {
    const state = newState(project());
    const before = structuredClone(state.committed);
    const result = await placeBeatmapVideo(new LaterEdit(state), ASSET, 500_000, HERE);
    expect(result).toEqual({ status: 'failed', problem: 'it does not overlap the play' });
    expect(state.committed).toEqual(before);
    expect(state.undoLabel).toBeNull();
  });
});

describe('putting the video on the time line while things happen', () => {
  const placing = (state: ReturnType<typeof newState>, options: Partial<PlaceOptions> = {}) =>
    placeBeatmapVideo(new LaterEdit(state), ASSET, 0, { ...HERE, ...options });

  it('puts nothing in the project once the screen is gone, whenever it went', async () => {
    const early = newState(project());
    const before = structuredClone(early.committed);
    // Gone while the file is looked at.
    whileLooking = () => early.close();
    expect(await placing(early)).toEqual({ status: 'gone' });
    whileLooking = null;
    expect(early.committed).toEqual(before);
    // Gone while an edit of the user's ends.
    const late = newState(project());
    late.preview({});
    const waiting = placing(late);
    late.close();
    late.cancel();
    expect(await waiting).toEqual({ status: 'gone' });
    expect(late.undoLabel).toBeNull();
  });

  it('puts nothing in another version opened meanwhile, and says so', async () => {
    const state = newState(project());
    const other = project();
    whileLooking = () => state.reset(other);
    const placed = await placing(state);
    whileLooking = null;
    expect(placed).toEqual({ status: 'other' });
    expect(describeAdded(placed)).toMatch(/added to the library.*another version was opened/);
    expect(state.committed).toBe(other);
  });

  it('does not take the selection when the user did something meanwhile', async () => {
    const state = newState(project());
    const some = state.timeline.video.flatMap((track) => track.clips)[0]!.id;
    whileLooking = () => state.select({ clips: [some] });
    expect(await placing(state)).toEqual({ status: 'placed' });
    whileLooking = null;
    expect(state.selected.clips).toEqual([some]);
  });

  it('waits for an edit in progress to end and keeps the edit', async () => {
    const state = newState(project());
    const named = structuredClone(state.timeline);
    named.video[0]!.clips[0]!.name = 'Mine';
    state.preview({ timeline: named });
    expect(state.dragging).toBe(true);
    const waiting = placing(state);
    await quietFor(250);
    // Still waiting: nothing was committed over the user's drag.
    expect(state.dragging).toBe(true);
    expect(state.undoLabel).toBeNull();
    state.finish('Rename');
    expect(await waiting).toEqual({ status: 'placed' });
    expect(state.timeline.video[0]!.clips[0]!.name).toBe('Mine');
    expect(state.undo()).toMatch(/^Add Video/);
    expect(state.undo()).toBe('Rename');
  });

  it('gives up, without losing the edit, when the edit does not end in time', async () => {
    const state = newState(project());
    state.preview({});
    const result = await placing(state, { maxWaitMs: 150 });
    expect(result).toMatchObject({ status: 'failed', problem: expect.stringMatching(/edited/) });
    expect(state.dragging).toBe(true);
    expect(state.timeline.video.some((track) => track.beatmapVideo === true)).toBe(false);
  });

  it('leaves the selection alone unless it is asked to select the clip', async () => {
    const state = newState(project());
    const some = state.timeline.video.flatMap((track) => track.clips)[0]!.id;
    state.select({ clips: [some] });
    expect(await placing(state, { select: false })).toEqual({ status: 'placed' });
    expect(state.selected.clips).toEqual([some]);
    const other = newState(project());
    await placing(other, { select: true });
    const placed = other.timeline.video.find((track) => track.beatmapVideo === true)!.clips[0]!;
    expect(other.selected.clips).toEqual([placed.id]);
  });

  it('puts no second clip of a file that has one on the track, in a row or at once', async () => {
    const state = newState(project());
    expect(await placing(state)).toEqual({ status: 'placed' });
    expect(await placing(state)).toEqual({ status: 'already' });
    const track = state.timeline.video.filter((entry) => entry.beatmapVideo === true);
    expect(track).toHaveLength(1);
    expect(track[0]!.clips).toHaveLength(1);
    // Deleted from the track, it can be put again.
    const clip = track[0]!.clips[0]!;
    state.edit({ op: 'delete', clips: [clip.id], alone: false });
    expect(await placing(state)).toEqual({ status: 'placed' });
    expect(state.timeline.video.filter((entry) => entry.beatmapVideo === true)).toHaveLength(1);
  });

  it('shares one add between the new project and the Project row: one import, one clip', async () => {
    const state = newState(project());
    const file = beatmapVideoFile(
      parsedWith({ filename: 'video/third.avi', offset: 0 }),
      MANIFEST,
    ) as Extract<ReturnType<typeof beatmapVideoFile>, { kind: 'found' }>;
    inspection = { outcome: 'ready', linkable: true };
    calls.length = 0;
    const [auto, row] = await Promise.all([
      addBeatmapVideo(state, file, { ...HERE, select: false, prefs: () => DEFAULT_PREFS.media }),
      addBeatmapVideo(state, file, { ...HERE, prefs: () => DEFAULT_PREFS.media }),
    ]);
    expect(auto).toEqual({ status: 'placed' });
    expect(row).toBe(auto);
    expect(calls.filter((entry) => entry.channel === 'media.import')).toHaveLength(1);
    expect(
      state.timeline.video.filter((entry) => entry.beatmapVideo === true).flatMap((t) => t.clips),
    ).toHaveLength(1);
    // The Project row pressed later finds the clip there.
    expect(
      await addBeatmapVideo(state, file, { ...HERE, prefs: () => DEFAULT_PREFS.media }),
    ).toEqual({ status: 'already' });
  });
});

describe('a new project', () => {
  const prefsWith = (beatmapVideo: boolean): Prefs => ({
    ...DEFAULT_PREFS,
    playback: { ...DEFAULT_PREFS.playback, beatmapVideo },
  });
  const run = async (
    beatmapVideo: boolean,
    video: { filename: string; offset: number } | null,
    toasts: string[] = [],
  ) => {
    const state = newState(project());
    calls.length = 0;
    await addBeatmapVideoToNewProject({
      state,
      data: { parsed: parsedWith(video), manifest: MANIFEST },
      prefs: () => prefsWith(beatmapVideo),
      layoutPresets: { find: () => null },
      toast: (message) => toasts.push(message),
    });
    return state;
  };
  const clipNames = (state: ReturnType<typeof newState>) =>
    state.timeline.video.flatMap((track) => track.clips.map(() => track.name));

  it('has no video clip when the setting is off, and does not even look at the file', async () => {
    const state = await run(false, { filename: 'video/clip.avi', offset: 0 });
    expect(calls).toEqual([]);
    expect(clipNames(state)).not.toContain('Beatmap video');
    expect(state.undoLabel).toBeNull();
  });

  it('gets the video with the default settings, imported without sound', async () => {
    expect(DEFAULT_PREFS.playback.beatmapVideo).toBe(true);
    inspection = { outcome: 'convert', conversion: { label: 'AVI → H.264 MP4' } };
    const state = await run(DEFAULT_PREFS.playback.beatmapVideo, {
      filename: 'video/clip.avi',
      offset: 0,
    });
    expect(clipNames(state)).toContain('Beatmap video');
    const channels = calls.map((entry) => entry.channel);
    expect(channels).toEqual(['media.inspectSetFile', 'media.import']);
    expect(calls[0]!.request).toMatchObject({
      url: 'ord://imported/songs/set1/Video/Clip.avi',
      prefs: { sounds: 'none' },
    });
    expect(calls[1]!.request).toMatchObject({
      items: [{ store: 'copy', sounds: { tracks: [], mix: false } }],
    });
  });

  it('links a file that is read as it is, under the beatmap’s name, and converts an old format', async () => {
    const lazer = { id: 'lazer:set1', files: MANIFEST.files };
    const tracked = async (name: string, outcome: Record<string, unknown>, manifest = lazer) => {
      inspection = outcome;
      calls.length = 0;
      const file = beatmapVideoFile(parsedWith({ filename: name, offset: 0 }), manifest);
      const state = newState(project());
      await addBeatmapVideo(state, file, {
        ...HERE,
        prefs: () => DEFAULT_PREFS.media,
      });
      return calls.find((entry) => entry.channel === 'media.import')!.request;
    };
    expect(await tracked('video/l1.avi', { outcome: 'ready', linkable: true })).toMatchObject({
      items: [{ store: 'link', beatmapVideo: { title: 'Artist - Title [Hard]', source: 'lazer' } }],
    });
    expect(
      await tracked('video/l2.avi', { outcome: 'convert', conversion: { label: 'x' } }),
    ).toMatchObject({
      items: [{ store: 'copy', beatmapVideo: { source: 'lazer' } }],
    });
    // A file that cannot be linked now (on a share, still being written) is copied.
    expect(await tracked('video/l4.avi', { outcome: 'ready', linkable: false })).toMatchObject({
      items: [{ store: 'copy' }],
    });
    // A set the application keeps itself may be removed: its video is copied.
    expect(
      await tracked('video/l3.avi', { outcome: 'ready', linkable: true }, MANIFEST),
    ).toMatchObject({
      items: [{ store: 'copy', beatmapVideo: { source: 'imported' } }],
    });
  });

  it('has no clip, only a note, for a missing file or one that cannot be converted', async () => {
    const toasts: string[] = [];
    const missing = await run(true, { filename: 'gone.mp4', offset: 0 }, toasts);
    expect(clipNames(missing)).not.toContain('Beatmap video');
    expect(toasts[0]).toMatch(/gone\.mp4.*missing/);
    inspection = { outcome: 'blocked', blockedBy: 'noFfmpeg' };
    const blocked = await run(true, { filename: 'video/other.avi', offset: 0 }, toasts);
    expect(clipNames(blocked)).not.toContain('Beatmap video');
    expect(toasts[1]).toMatch(/ffmpeg is needed/);
    expect(calls.map((entry) => entry.channel)).toEqual(['media.inspectSetFile']);
    inspection = { outcome: 'ready', linkable: true };
    importError = { code: 'INTERNAL', message: 'EIO: i/o error, open /home/me/library/x' };
    const failed = await run(true, { filename: 'video/l5.avi', offset: 0 }, toasts);
    importError = { code: 'NEWER_VERSION', message: 'A newer version made this. Update the app.' };
    await run(true, { filename: 'video/l6.avi', offset: 0 }, toasts);
    importError = null;
    expect(clipNames(failed)).not.toContain('Beatmap video');
    expect(toasts.slice(2)).toEqual([
      'The beatmap’s video could not be used: Something went wrong in the application.',
      'The beatmap’s video could not be used: A newer version made this. Update the app.',
    ]);
    // A beatmap without a video does nothing, however the setting is.
    const none = await run(true, null, toasts);
    expect(clipNames(none)).not.toContain('Beatmap video');
    expect(toasts).toHaveLength(4);
  });
});
