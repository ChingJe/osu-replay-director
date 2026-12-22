/**
 * Putting several files on the time line at once (dropped from the desktop): one step of the
 * history, in a row or each from the playhead, and the places held for files still being imported.
 */
import { builtinSceneChoices } from '@ord/core';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES, elementClipsOf } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

const PICTURE = 'b'.repeat(64);
const OTHER = 'e'.repeat(64);
const SOUND = 'c'.repeat(64);
const VIDEO = 'd'.repeat(64);

vi.mock('../src/assets/asset-catalogue.ts', () => ({
  assetType: (sha256: string) => (sha256 === SOUND ? 'wav' : sha256 === VIDEO ? 'mp4' : 'png'),
  knownAssets: () =>
    new Map(
      [
        { sha256: SOUND, type: 'wav', name: 'voice.wav', bytes: 1, durationMs: 2000 },
        {
          sha256: VIDEO,
          type: 'mp4',
          name: 'clip.mp4',
          bytes: 1,
          durationMs: 4000,
          sounds: { tracks: [0], mix: false },
        },
        { sha256: PICTURE, type: 'png', name: 'logo.png', bytes: 1, durationMs: null },
        { sha256: OTHER, type: 'png', name: 'other.png', bytes: 1, durationMs: null },
      ].map((asset) => [asset.sha256, asset]),
    ),
  mediaLengths: () => new Map([[SOUND, 2000]]),
}));
vi.mock('../src/assets/audio-files.ts', () => ({ audioProblem: async () => null }));
vi.mock('../src/assets/media-shape.ts', () => ({
  mediaShape: async (sha256: string) =>
    sha256 === VIDEO
      ? { width: 1080, height: 1920, durationMs: 4000, soundTracks: 1 }
      : { width: 800, height: 600, durationMs: null, soundTracks: 0 },
}));

const { placeFiles } = await import('../src/studio/library/place-file.ts');
const { placeholderBlocks } = await import('../src/studio/drop/drop-placeholders.ts');
const { PendingPlacements, pendingBlockViews, progressText } =
  await import('../src/studio/drop/pending-placements.ts');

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

const PARAMS = {
  rules: DEFAULT_TIMELINE_RULES,
  cards: builtinSceneChoices(),
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};
const OPTIONS = {
  scene: 'gameplay',
  playhead: 0,
  drop: null,
  params: PARAMS,
  pictureMs: 5000,
} as const;

/** The clips a placing added: kind and start. */
function added(before: StudioProject['timeline'], after: StudioProject['timeline']) {
  const had = new Set([...before.video, ...before.audio].flatMap((t) => t.clips.map((c) => c.id)));
  return [...after.video, ...after.audio].flatMap((track) =>
    track.clips.filter((clip) => !had.has(clip.id)).map((clip) => [clip.kind, clip.start] as const),
  );
}

describe('placing several files', () => {
  it('gives the reason of a project that refuses the change, and selects nothing', async () => {
    const state = newState(project(), FACTS);
    vi.spyOn(state, 'commit').mockReturnValue({ ok: false, reason: 'No room' });
    expect(await placeFiles(state, [PICTURE], OPTIONS)).toEqual({ ok: false, problem: 'No room' });
    expect(state.hasSelection).toBe(false);
  });

  it('lays them in a row as one step, with every file in the project’s media list', async () => {
    const state = newState(project(), FACTS);
    const before = structuredClone(state.timeline);
    const result = await placeFiles(state, [PICTURE, VIDEO, SOUND], {
      ...OPTIONS,
      drop: { track: null, at: 10_000 },
    });
    expect(result).toMatchObject({ ok: true, name: '3 files' });
    const clips = added(before, state.timeline);
    expect(clips).toEqual([
      ['element', 10_000],
      ['element', 15_000],
      ['media', 15_000],
      ['media', 19_000],
    ]);
    expect(state.project.media.map((asset) => asset.name)).toEqual([
      'logo.png',
      'clip.mp4',
      'voice.wav',
    ]);
    // One undo takes the lot back.
    expect(state.undo()).toMatch(/^Add 3 files/);
    expect(state.project.media).toEqual([]);
    expect(elementClipsOf(state.timeline).some((clip) => clip.options.file === PICTURE)).toBe(
      false,
    );
    expect(state.undoLabel).toBeNull();
  });

  it('puts each file from the playhead on tracks of its own, in the box it is given', async () => {
    const state = newState(project(), FACTS);
    const before = structuredClone(state.timeline);
    const result = await placeFiles(state, [PICTURE, OTHER], {
      ...OPTIONS,
      playhead: 2000,
      arrangement: 'each',
      boxOf: (shape, index) => ({ x: index * 10, y: 5, width: shape?.width ?? 1, height: 7 }),
    });
    expect(result.ok).toBe(true);
    const pictures = elementClipsOf(state.timeline).filter(
      (clip) => clip.options.file !== undefined,
    );
    expect(pictures.map((clip) => clip.transform.rect)).toEqual([
      { x: 0, y: 5, width: 800, height: 7 },
      { x: 10, y: 5, width: 800, height: 7 },
    ]);
    const starts = added(before, state.timeline).map(([, start]) => start);
    expect(starts[0]).toBeCloseTo(2000, 3);
    expect(starts[1]).toBeCloseTo(2000, 3);
    expect(state.undo()).not.toBeNull();
    expect(elementClipsOf(state.timeline).some((clip) => clip.options.file === PICTURE)).toBe(
      false,
    );
  });

  it('refuses a list with a file the library no longer has, and changes nothing', async () => {
    const state = newState(project(), FACTS);
    const before = structuredClone(state.committed);
    expect(await placeFiles(state, [PICTURE, 'f'.repeat(64)], OPTIONS)).toMatchObject({
      ok: false,
    });
    expect(await placeFiles(state, [], OPTIONS)).toMatchObject({ ok: false });
    expect(state.committed).toEqual(before);
  });
});

describe('the places held while files import', () => {
  const plans = [
    { sound: false, durationMs: 5000, soundTracks: 0 },
    { sound: false, durationMs: 3000, soundTracks: 1 },
    { sound: true, durationMs: 2000, soundTracks: 1 },
  ];

  it('are on the tracks the files will go on, one block for each clip, from where they were dropped', () => {
    const state = newState(project(), FACTS);
    const [picture, video, sound] = placeholderBlocks(state, PARAMS, plans, null, 1000);
    // No track of the kind exists yet: every block is on a new one.
    expect(picture).toEqual([{ lane: 'video', track: null, start: 1000, duration: 5000 }]);
    expect(video).toEqual([
      { lane: 'video', track: null, start: 6000, duration: 3000 },
      { lane: 'audio', track: null, start: 6000, duration: 3000 },
    ]);
    expect(sound).toEqual([{ lane: 'audio', track: null, start: 9000, duration: 2000 }]);
  });

  it('name an existing track when the files go on one', async () => {
    const state = newState(project(), FACTS);
    const had = new Set(state.timeline.video.map((entry) => entry.id));
    await placeFiles(state, [PICTURE], { ...OPTIONS, drop: { track: null, at: 0 } });
    const track = state.timeline.video.find((entry) => !had.has(entry.id))!;
    const [blocks] = placeholderBlocks(state, PARAMS, [plans[0]!], track.id, 9000);
    expect(blocks).toEqual([{ lane: 'video', track: track.id, start: 9000, duration: 5000 }]);
  });

  it('are given back when the job has ended, and say how far the job is', () => {
    const held = PendingPlacements.of(newState(project()));
    const told = vi.fn();
    held.subscribe(told);
    held.add({
      jobId: 'a',
      name: 'one.mkv',
      blocks: [{ lane: 'video', track: 't', start: 0, duration: 10 }],
      box: null,
    });
    held.add({ jobId: 'b', name: 'two.mkv', blocks: [], box: null });
    held.remove('a');
    held.remove('a');
    expect(held.all.map((entry) => entry.jobId)).toEqual(['b']);
    expect(told).toHaveBeenCalledTimes(3);
    const job = { stage: 'converting', ratio: 0.374 } as const;
    expect(progressText(job)).toBe('Converting… 37 %');
    expect(progressText({ stage: 'copying', ratio: null })).toBe('Copying…');
    expect(progressText(undefined)).toBe('Waiting…');
    held.add({
      jobId: 'c',
      name: 'c',
      blocks: [{ lane: 'audio', track: null, start: 5, duration: 6 }],
      box: null,
    });
    const views = pendingBlockViews(held.all, [
      {
        jobId: 'c',
        name: 'c',
        kind: 'copy',
        copyOf: null,
        label: null,
        stage: 'converting',
        ratio: 0.5,
        remainingMs: null,
      },
    ]);
    expect(views).toEqual([
      {
        jobId: 'c',
        name: 'c',
        lane: 'audio',
        track: null,
        start: 5,
        duration: 6,
        text: 'Converting… 50 %',
        ratio: 0.5,
      },
    ]);
  });
});
