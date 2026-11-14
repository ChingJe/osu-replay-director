/**
 * Adding a library item from a button or a drop: a failure is told instead of lost, and a sound
 * that is still being read is not added twice.
 */
import { defaultLayout } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MEDIA_PREFS } from '../src/prefs/media-prefs.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

const SOUND = 'c'.repeat(64);

const reads: { resolve: (problem: string | null) => void; reject: (error: Error) => void }[] = [];

vi.mock('../src/assets/audio-files.ts', () => ({
  audioProblem: () =>
    new Promise<string | null>((resolve, reject) => {
      reads.push({ resolve, reject });
    }),
}));
vi.mock('../src/assets/asset-catalogue.ts', () => ({
  assetType: (sha256: string) => (sha256 === SOUND ? 'wav' : null),
  knownAssets: () =>
    new Map([
      [SOUND, { sha256: SOUND, type: 'wav', name: 'voice.wav', bytes: 1, durationMs: null }],
    ]),
  mediaLengths: () => new Map(),
}));

const { addAndReport, isBeingAdded } = await import('../src/studio/library-add.ts');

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

describe('adding a library item and reporting what goes wrong', () => {
  it('reports a sound that cannot be read, and is ready to add again', async () => {
    const state = newState(project(), FACTS);
    const told: string[] = [];
    reads.length = 0;
    const done = addAndReport(state, { kind: 'file', sha256: SOUND }, OPTIONS, (p) => told.push(p));
    expect(isBeingAdded({ kind: 'file', sha256: SOUND })).toBe(true);
    reads[0]!.reject(new Error('The sound cannot be decoded'));
    await done;
    expect(told).toEqual(['The sound cannot be decoded']);
    expect(isBeingAdded({ kind: 'file', sha256: SOUND })).toBe(false);
    expect(state.undoLabel).toBeNull();
  });

  it('does not add a sound twice while its length is being read', async () => {
    const state = newState(project(), FACTS);
    const told: string[] = [];
    reads.length = 0;
    const item = { kind: 'file', sha256: SOUND } as const;
    const first = addAndReport(state, item, OPTIONS, (p) => told.push(p));
    const second = addAndReport(state, item, OPTIONS, (p) => told.push(p));
    await second;
    expect(reads).toHaveLength(1);
    reads[0]!.resolve('That sound is refused');
    await first;
    expect(told).toEqual(['That file is already being added', 'That sound is refused']);
  });

  it('reports a file the library does not have any more', async () => {
    const state = newState(project(), FACTS);
    const told: string[] = [];
    await addAndReport(state, { kind: 'file', sha256: 'd'.repeat(64) }, OPTIONS, (p) =>
      told.push(p),
    );
    expect(told).toEqual(['That file is not in the library any more']);
  });
});

describe('the project’s own media as a library item', () => {
  it('is read back from a drag, and an unknown item is not', async () => {
    const { itemOfDrag, dragData } = await import('../src/studio/library-add.ts');
    const item = { kind: 'project', item: 'results' } as const;
    const { type, data } = dragData(item);
    expect(type).toBe('application/x-ord-library-video');
    expect(itemOfDrag(data)).toEqual(item);
    expect(dragData({ kind: 'project', item: 'songStart' }).type).toBe(
      'application/x-ord-library-audio',
    );
    expect(itemOfDrag(JSON.stringify({ kind: 'project', item: 'nothing' }))).toBeNull();
  });

  it('is added as one step that Undo takes back, with the new track it opened', async () => {
    const state = newState(project(), FACTS);
    const before = state.committed.timeline;
    const options = { ...OPTIONS, playhead: 0 };
    const item = { kind: 'project', item: 'results' } as const;
    expect(await addAndReport(state, item, options, () => {})).toBeUndefined();
    const once = state.committed.timeline;
    expect(once.video.length).toBe(before.video.length + 1);
    // The same again finds the track busy: a second new track, a second step.
    await addAndReport(state, item, options, () => {});
    expect(state.committed.timeline.video.length).toBe(before.video.length + 2);
    state.undo();
    expect(state.committed.timeline).toEqual(once);
    state.undo();
    expect(state.committed.timeline).toEqual(before);
  });
});
