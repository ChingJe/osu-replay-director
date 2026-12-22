/**
 * Adding a library item from a button or a drop: a failure is told instead of lost, and a sound
 * that is still being read is not added twice.
 */
import { builtinSceneChoices } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES, elementClipsOf } from '@ord/core/edit';
import { describe, expect, it, vi } from 'vitest';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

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

const { addAndReport, isBeingAdded, planElement } =
  await import('../src/studio/library/library-add.ts');

function project(shape?: 'vertical'): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: { ...newTimeline(), ...(shape === undefined ? {} : { shape }) },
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
  playhead: 0,
  drop: null,
  params: PARAMS,
  fit: () => {},
  pictureMs: 5000,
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

describe('an element of the Elements tab as a library item', () => {
  it('adds a text on a new track from the playhead, to the end of the clip it is over', () => {
    const state = newState(project(), FACTS);
    const before = state.committed.timeline;
    const plan = planElement(
      state,
      { kind: 'element', type: 'text' },
      { ...OPTIONS, playhead: 12_000 },
    );
    if (typeof plan === 'string') throw new Error(plan);
    // Nothing is made until the plan is committed.
    expect(state.committed.timeline).toBe(before);
    expect(plan.timeline.video.length).toBe(before.video.length + 1);
    const track = plan.timeline.video.at(-1)!;
    expect(track.clips).toHaveLength(1);
    const [clip] = elementClipsOf(plan.timeline).filter((entry) => entry.id === plan.clip);
    expect(clip).toMatchObject({ type: 'text', start: 12_000 });
    expect(track.clips[0]!.id).toBe(plan.clip);
    // It lasts to the end of the play it starts over.
    const play = before.video.find((entry) => entry.id === 'playfield')!.clips[0]!;
    expect(clip!.start + clip!.duration).toBeCloseTo(
      play.start + (play as { outPoint: number }).outPoint - (play as { inPoint: number }).inPoint,
      3,
    );
  });

  it('keeps an element dropped on the monitor inside the frame of the video', () => {
    const dropped = (shape?: 'vertical') => {
      const plan = planElement(
        newState(project(shape), FACTS),
        { kind: 'element', type: 'stars' },
        { ...OPTIONS, playhead: 12_000, point: { x: 5000, y: 5000 } },
      );
      if (typeof plan === 'string') throw new Error(plan);
      return plan.box!;
    };
    const wide = dropped();
    expect([wide.x + wide.width, wide.y + wide.height]).toEqual([1920, 1080]);
    const tall = dropped('vertical');
    expect([tall.x + tall.width, tall.y + tall.height]).toEqual([1080, 1920]);
  });

  it('adds a HUD element on a new track over the playfield, reading the replay with it', () => {
    const state = newState(project(), FACTS);
    const before = state.committed.timeline;
    // The default look has no stars widget: the Elements tab offers it.
    const plan = planElement(
      state,
      { kind: 'element', type: 'stars' },
      { ...OPTIONS, playhead: 12_000 },
    );
    if (typeof plan === 'string') throw new Error(plan);
    const clip = elementClipsOf(plan.timeline).find((entry) => entry.id === plan.clip)!;
    const play = before.video
      .flatMap((track) => track.clips)
      .find((entry) => entry.kind === 'playfield')!;
    expect(clip.type).toBe('stars');
    expect(clip.start).toBe(play.start);
    expect(clip.replay).not.toBeNull();
    expect(plan.timeline.video.length).toBe(before.video.length + 1);
    // As one step of the history: committed through the state, one Undo takes it back.
    const done = state.edit({ op: 'addElement', type: 'stars', at: 12_000 });
    expect(done.ok).toBe(true);
    expect(elementClipsOf(state.timeline).some((entry) => entry.type === 'stars')).toBe(true);
    state.undo();
    expect(state.committed.timeline).toEqual(before);
  });
});
