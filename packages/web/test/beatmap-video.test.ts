/**
 * The beatmap's video in a project: finding its file in the set, putting it on the time line as
 * an ordinary clip on a track of its own (no sound, dimmed on the video itself), and a new
 * project taking it only when the setting says so.
 */
import { describe, expect, it, vi } from 'vitest';
import { defaultLayout } from '@ord/core';
import type { AssetInfo, BeatmapSetManifest } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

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

vi.mock('../src/ipc.ts', () => ({
  call: async (channel: string, request: unknown) => {
    calls.push({ channel, request });
    if (channel === 'media.inspectSetFile') return { token: 't'.repeat(32), ...inspection };
    if (channel === 'media.import')
      return { jobs: [{ token: 't'.repeat(32), jobId: 'j'.repeat(32) }] };
    throw new Error(`unexpected ${channel}`);
  },
}));
vi.mock('../src/studio/media/import/import-jobs.ts', () => ({
  // The job ends at once, with the video in the library.
  trackImport: (
    job: { name: string },
    onEnd: (end: { job: unknown; asset: AssetInfo | null; error: null }) => void,
  ) => queueMicrotask(() => onEnd({ job, asset: ASSET, error: null })),
}));
vi.mock('../src/assets/asset-catalogue.ts', () => ({
  mediaLengths: () => new Map(),
  rememberAsset: () => {},
  hasAsset: () => true,
}));
vi.mock('../src/assets/media-shape.ts', () => ({
  mediaShape: async () => ({ width: 1280, height: 720, durationMs: 6000, soundTracks: 2 }),
}));

const { beatmapVideoFile, placeBeatmapVideo } = await import('../src/studio/beatmap-video.ts');
const { addBeatmapVideoToNewProject } = await import('../src/play/new-project-video.ts');

const PARAMS = { rules: DEFAULT_TIMELINE_RULES, gameplayBackground: DEFAULT_BACKGROUNDS.gameplay };

function project(): StudioProject {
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
    media: [],
    thumbnailSource: { kind: 'project' },
    youtube: {} as StudioProject['youtube'],
  };
}

const MANIFEST: BeatmapSetManifest = {
  id: 'imported:set1',
  files: { 'video/clip.avi': 'Video/Clip.avi', 'video/other.avi': 'Video/Other.avi' },
};
const parsedWith = (video: { filename: string; offset: number } | null) =>
  ({ events: { background: null, breaks: [], video } }) as never;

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
    });
  });
});

describe('putting the video on the time line', () => {
  it('makes an ordinary muted clip on the Beatmap video track above the background, as one step', async () => {
    const state = newState(project());
    const before = structuredClone(state.committed);
    // The play starts at beatmap time -1000, after the two cards of 5 s: video time 10,000.
    const result = await placeBeatmapVideo(state, ASSET, 0, PARAMS);
    expect(result).toEqual({ ok: true });
    const names = state.timeline.video.map((track) => track.name);
    const at = names.indexOf('Beatmap video');
    expect(at).toBe(names.indexOf('Background') + 1);
    const [clip] = state.timeline.video[at]!.clips;
    expect(clip).toMatchObject({ kind: 'element', start: 11_000, duration: 6000 });
    const element = state.layout.elements.find(
      (entry) => entry.id === (clip as { elementId: string }).elementId,
    )!;
    expect(element).toMatchObject({
      type: 'video',
      name: 'Beatmap video',
      scenes: ['gameplay'],
      options: { file: VIDEO, fit: 'cover', audio: 'muted', dim: 70 },
      rect: { x: 0, y: 0, width: 1920, height: 1080 },
    });
    // First in the layout's order, behind the playfield, as the player draws it.
    expect(state.layout.elements[0]!.id).toBe(element.id);
    // The sound of the video is not on the time line.
    expect(state.timeline.audio.flatMap((track) => track.clips)).toEqual(
      before.timeline.audio.flatMap((track) => track.clips),
    );
    expect(state.project.media.map((asset) => asset.sha256)).toEqual([VIDEO]);
    expect(state.undo()).toMatch(/^Add Beatmap video/);
    expect(state.committed).toEqual(before);
  });

  it('takes its dim from the background’s, on the video and not on its opacity', async () => {
    const state = newState(project());
    await placeBeatmapVideo(state, ASSET, 0, {
      ...PARAMS,
      gameplayBackground: { dim: 0.4, blur: 0, colour: null },
    });
    const element = state.layout.elements.find((entry) => entry.options.file === VIDEO)!;
    expect(element.options.dim).toBe(40);
    expect(element.opacity).toBe(1);
  });

  it('puts nothing on the time line for a video that is outside the play', async () => {
    const state = newState(project());
    const before = structuredClone(state.committed);
    const result = await placeBeatmapVideo(state, ASSET, 500_000, PARAMS);
    expect(result).toMatchObject({ ok: false, problem: 'it does not overlap the play' });
    expect(state.committed).toEqual(before);
    expect(state.undoLabel).toBeNull();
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
      prefs: prefsWith(beatmapVideo),
      gone: () => false,
      toast: (message) => toasts.push(message),
    });
    return state;
  };
  const clipNames = (state: ReturnType<typeof newState>) =>
    state.timeline.video.flatMap((track) => track.clips.map(() => track.name));

  it('has no video clip by default, and does not even look at the file', async () => {
    expect(DEFAULT_PREFS.playback.beatmapVideo).toBe(false);
    const state = await run(false, { filename: 'video/clip.avi', offset: 0 });
    expect(calls).toEqual([]);
    expect(clipNames(state)).not.toContain('Beatmap video');
    expect(state.undoLabel).toBeNull();
  });

  it('gets the video when the setting is on, imported without sound', async () => {
    inspection = { outcome: 'convert', conversion: { label: 'AVI → H.264 MP4' } };
    const state = await run(true, { filename: 'video/clip.avi', offset: 0 });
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
    // A beatmap without a video does nothing, however the setting is.
    const none = await run(true, null, toasts);
    expect(clipNames(none)).not.toContain('Beatmap video');
    expect(toasts).toHaveLength(2);
  });
});
