/**
 * Putting a library file on the time line also puts it in the project's media list, in the same
 * step of the history.
 */
import { describe, expect, it, vi } from 'vitest';
import { MAX_ASSETS, defaultLayout } from '@ord/core';
import type { AssetRef } from '@ord/core';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

const PICTURE = 'b'.repeat(64);
const OTHER = 'e'.repeat(64);
const SOUND = 'c'.repeat(64);

vi.mock('../src/assets/asset-catalogue.ts', () => ({
  assetType: (sha256: string) => (sha256 === SOUND ? 'wav' : 'png'),
  knownAssets: () =>
    new Map([
      [SOUND, { sha256: SOUND, type: 'wav', name: 'voice.wav', bytes: 1, durationMs: 2000 }],
      [PICTURE, { sha256: PICTURE, type: 'png', name: 'logo.png', bytes: 1, durationMs: null }],
      [OTHER, { sha256: OTHER, type: 'png', name: 'other.png', bytes: 1, durationMs: null }],
    ]),
  mediaLengths: () => new Map([[SOUND, 2000]]),
}));

/** The shapes the files have; a file not listed cannot be read. */
const shapes = new Map<string, { width: number; height: number }>();
vi.mock('../src/assets/media-shape.ts', () => ({
  mediaShape: async (sha256: string) => {
    const shape = shapes.get(sha256);
    return shape === undefined ? null : { ...shape, durationMs: null, hasAudio: false };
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
    layoutPresetId: null,
    edited: false,
    thumbnail: {} as StudioProject['thumbnail'],
    media,
    thumbnailSource: { kind: 'project' },
    youtube: {} as StudioProject['youtube'],
  };
}

const OPTIONS = { scene: 'gameplay', playhead: 0, drop: null } as const;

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
