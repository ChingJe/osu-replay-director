/**
 * The ghost of a dragged item over the timeline is the clip the drop makes: the same start, length
 * and track, also when the track under the pointer is busy, found by running the drop's own
 * placing on a copy of the project. Dropping on the monitor is told from the same plans.
 */
import { builtinSceneChoices } from '@ord/core';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BACKGROUNDS,
  DEFAULT_TIMELINE_RULES,
  clipDuration,
  elementClipsOf,
} from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

const PICTURE = 'b'.repeat(64);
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
      ].map((asset) => [asset.sha256, asset]),
    ),
  mediaLengths: () => new Map([[SOUND, 2000]]),
}));
vi.mock('../src/studio/library/place-notice.ts', () => ({ showPlacedNotice: () => {} }));
vi.mock('../src/assets/audio-files.ts', () => ({ audioProblem: async () => null }));
vi.mock('../src/assets/media-shape.ts', () => ({
  mediaShape: async (sha256: string) =>
    sha256 === VIDEO
      ? { width: 1920, height: 1080, durationMs: 4000, soundTracks: 1 }
      : { width: 800, height: 600, durationMs: null, soundTracks: 0 },
}));

const { addAndReport } = await import('../src/studio/library/library-add.ts');
const { lookAtFiles } = await import('../src/studio/library/place-file.ts');
const { previewItemOnMonitor, previewItemOnTimeline } =
  await import('../src/studio/drop/item-drop.ts');
type LibraryItem = import('../src/studio/library/library-add.ts').LibraryItem;

function project(): StudioProject {
  return {
    theme: null,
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

const CONTEXT = {
  scene: 'gameplay',
  playhead: 3000,
  params: {
    rules: DEFAULT_TIMELINE_RULES,
    cards: builtinSceneChoices(),
    gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
  },
  pictureMs: 5000,
  fit: () => {},
} as const;

/** The clips of `after` that `before` does not have: lane, track (null for a new one), start, length. */
function made(before: EditTimeline, after: EditTimeline) {
  const hadClips = new Set(
    [...before.video, ...before.audio].flatMap((track) => track.clips.map((clip) => clip.id)),
  );
  const hadTracks = new Set([...before.video, ...before.audio].map((track) => track.id));
  const rows = (lane: 'video' | 'audio') =>
    (lane === 'video' ? after.video : after.audio).flatMap((track) =>
      track.clips
        .filter((clip) => !hadClips.has(clip.id))
        .map((clip) => ({
          lane,
          track: hadTracks.has(track.id) ? track.id : null,
          start: clip.start,
          duration: clipDuration(clip, after.clockRate),
        })),
    );
  const order = (a: { lane: string; start: number }, b: { lane: string; start: number }) =>
    a.lane.localeCompare(b.lane) || a.start - b.start;
  return [...rows('video'), ...rows('audio')].sort(order);
}

/** The ghost of `item` dragged to `pointed` at `at`, and the clips the drop then makes. */
async function ghostAndDrop(
  state: ReturnType<typeof newState>,
  item: LibraryItem,
  pointed: string | null,
  at: number,
) {
  const looked = item.kind === 'file' ? await lookAtFiles(state, [item.sha256], 5000) : null;
  const shown = previewItemOnTimeline(state, CONTEXT, { id: 'drag', item, looked }, pointed, at);
  const before = structuredClone(state.committed.timeline);
  const problems: string[] = [];
  await addAndReport(state, item, { ...CONTEXT, drop: { track: pointed, at } }, (p) =>
    problems.push(p),
  );
  expect(problems).toEqual([]);
  if (!shown.preview.ok) throw new Error(shown.preview.text);
  return {
    shown,
    ghost: [...shown.preview.blocks]
      .map(({ lane, track, start, duration }) => ({ lane, track, start, duration }))
      .sort((a, b) => a.lane.localeCompare(b.lane) || a.start - b.start),
    actual: made(before, state.committed.timeline),
    before,
  };
}

describe('the ghost of a dragged item is the clip the drop makes', () => {
  it.each([
    ['a card of the project', { kind: 'project', item: 'results' }],
    ['a picture of the library', { kind: 'file', sha256: PICTURE }],
    ['a video with its sound', { kind: 'file', sha256: VIDEO }],
    ['a sound file', { kind: 'file', sha256: SOUND }],
    ['an element of the Elements tab', { kind: 'element', type: 'text' }],
  ] as const)('for %s dropped where no track is pointed', async (_name, item) => {
    const state = newState(project(), FACTS);
    const { ghost, actual } = await ghostAndDrop(state, item, null, 41_200);
    expect(actual.length).toBeGreaterThan(0);
    expect(ghost).toEqual(actual);
  });

  it('gives a picture its real length (Pictures last) and a video its file’s, sound clips too', async () => {
    const state = newState(project(), FACTS);
    const picture = await ghostAndDrop(state, { kind: 'file', sha256: PICTURE }, null, 10_000);
    expect(picture.ghost.map((block) => block.duration)).toEqual([5000]);
    const video = await ghostAndDrop(state, { kind: 'file', sha256: VIDEO }, null, 60_000);
    expect(video.ghost.map((block) => block.lane)).toEqual(['audio', 'video']);
    for (const block of video.ghost) expect(block.duration).toBeCloseTo(4000, 3);
  });

  it('goes to the alternative track when the one under the pointer is busy, as the drop does', async () => {
    const state = newState(project(), FACTS);
    const busy = state.committed.timeline.video.find((track) => track.id === 'playfield')!;
    const at = busy.clips[0]!.start + 20;
    for (const item of [
      { kind: 'file', sha256: PICTURE },
      { kind: 'project', item: 'results' },
    ] as const) {
      const fresh = newState(project(), FACTS);
      const { ghost, actual } = await ghostAndDrop(fresh, item, 'playfield', at);
      expect(ghost).toEqual(actual);
      expect(ghost.every((block) => block.track !== 'playfield')).toBe(true);
    }
  });

  it('goes on the track under the pointer when it is free, at the time of the pointer', async () => {
    const state = newState(project(), FACTS);
    const free = state.committed.timeline.video.find(
      (track) => track.id !== 'playfield' && !track.locked,
    )!;
    const { ghost, actual } = await ghostAndDrop(
      state,
      { kind: 'file', sha256: PICTURE },
      free.id,
      900_000,
    );
    expect(ghost).toEqual(actual);
    expect(ghost[0]!.track).toBe(free.id);
    expect(ghost[0]!.start).toBeCloseTo(900_000, 3);
  });

  it('leaves the project as it was while it works the ghost out', async () => {
    const state = newState(project(), FACTS);
    const before = structuredClone(state.committed);
    previewItemOnTimeline(
      state,
      CONTEXT,
      { id: 'drag', item: { kind: 'element', type: 'text' }, looked: null },
      null,
      5000,
    );
    previewItemOnTimeline(
      state,
      CONTEXT,
      { id: 'drag', item: { kind: 'project', item: 'results' }, looked: null },
      null,
      5000,
    );
    expect(state.committed).toEqual(before);
    expect(state.undoLabel).toBeNull();
  });

  it('is a sketch of a fixed width while the file is still being read', () => {
    const state = newState(project(), FACTS);
    const shown = previewItemOnTimeline(
      state,
      CONTEXT,
      { id: 'drag', item: { kind: 'file', sha256: VIDEO }, looked: null },
      null,
      0,
    );
    expect(shown).toMatchObject({ sketch: true, preview: { ok: true } });
  });
});

describe('an item dragged over the monitor', () => {
  const point = { x: 960, y: 540 };

  it('shows a sound as one that cannot be shown on screen', () => {
    const state = newState(project(), FACTS);
    for (const item of [
      { kind: 'file', sha256: SOUND },
      { kind: 'project', item: 'songStart' },
    ] as const) {
      const shown = previewItemOnMonitor(state, CONTEXT, { id: 'drag', item, looked: null }, point);
      expect(shown).toMatchObject({ denied: true, text: 'Sound cannot be shown on screen' });
    }
  });

  it('puts a picture at the point, a third of the frame long, and a full-frame item at the playhead', async () => {
    const state = newState(project(), FACTS);
    const looked = await lookAtFiles(state, [PICTURE], 5000);
    const picture = previewItemOnMonitor(
      state,
      CONTEXT,
      { id: 'drag', item: { kind: 'file', sha256: PICTURE }, looked },
      point,
    );
    expect(picture).toMatchObject({
      denied: false,
      box: { x: 640, y: 300, width: 640, height: 480 },
    });
    const card = previewItemOnMonitor(
      state,
      CONTEXT,
      { id: 'drag', item: { kind: 'project', item: 'results' }, looked: null },
      point,
    );
    expect(card.denied).toBe(false);
    expect(card.box).toBeNull();
    expect(card.text).toMatch(/^Place on .* at 0:03\.00$/);
  });

  it('makes the clip of a picture at the playhead, with its element at the point', async () => {
    const state = newState(project(), FACTS);
    const before = structuredClone(state.committed.timeline);
    await addAndReport(
      state,
      { kind: 'file', sha256: PICTURE },
      { ...CONTEXT, drop: null, point },
      (problem) => {
        throw new Error(problem);
      },
    );
    const [clip] = made(before, state.committed.timeline);
    expect(clip).toMatchObject({ start: 3000, duration: 5000 });
    const picture = elementClipsOf(state.committed.timeline).find(
      (entry) => entry.options.file === PICTURE,
    )!;
    expect(picture.transform.rect).toMatchObject({ x: 640, y: 300, width: 640, height: 480 });
  });
});
