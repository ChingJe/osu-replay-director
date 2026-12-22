/**
 * The timeline's "Add the video's sound": offered for a video clip with no linked sound when its
 * file has a sound track, made as one step of the history, and undone with it.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AssetInfo } from '@ord/core';
import type { MediaShape } from '../src/assets/media-shape.ts';
import type { StudioProject } from '../src/project/project.ts';
import { clipMenu } from '../src/studio/timeline/menus.ts';
import { newState, newTimeline, withElement } from './project-fixtures.ts';

vi.mock('../src/ipc.ts', () => ({ call: vi.fn() }));

const shapes = new Map<string, MediaShape>();
vi.mock('../src/assets/media-shape.ts', () => ({
  knownShape: (sha256: string) => shapes.get(sha256) ?? null,
  mediaShape: (sha256: string) => Promise.resolve(shapes.get(sha256) ?? null),
}));

const { rememberAsset } = await import('../src/assets/asset-catalogue.ts');
const { addVideoSound, prepareOffer, soundOffer } =
  await import('../src/studio/media/video-sound.ts');

const VIDEO = 'a'.repeat(64);

const info = (sounds?: AssetInfo['sounds']): AssetInfo => ({
  sha256: VIDEO,
  type: 'mp4',
  name: 'cam.mp4',
  bytes: 10,
  durationMs: 20_000,
  lastUsedMs: 0,
  ...(sounds === undefined ? {} : { sounds }),
});

const shapeOf = (soundTracks: number): MediaShape => ({
  width: 1280,
  height: 720,
  durationMs: 20_000,
  soundTracks,
});

/** A state with a video clip of `VIDEO` and no sound; the file as the library and the reader know it. */
function silentVideo(options: { shape: MediaShape | null; sounds?: AssetInfo['sounds'] }) {
  rememberAsset(info(options.sounds));
  shapes.clear();
  if (options.shape !== null) shapes.set(VIDEO, options.shape);
  const { timeline, id } = withElement(newTimeline(), 'video', VIDEO);
  const state = newState({ timeline, inOut: { in: null, out: null } } as StudioProject);
  return { state, id };
}

const soundClips = (state: ReturnType<typeof silentVideo>['state']) =>
  state.timeline.audio.flatMap((track) => track.clips).filter((clip) => clip.kind === 'media');

describe('what is offered for a video clip', () => {
  it('is nothing for a clip that is no video', () => {
    const { state } = silentVideo({ shape: shapeOf(1) });
    const playfield = state.timeline.video
      .flatMap((t) => t.clips)
      .find((c) => c.kind === 'playfield')!;
    expect(soundOffer(state.timeline, playfield.id)).toBeNull();
  });

  it('is every sound track on a clip of its own for a video imported without its sound', () => {
    const { state, id } = silentVideo({ shape: shapeOf(2), sounds: { tracks: [], mix: false } });
    expect(soundOffer(state.timeline, id)).toMatchObject({
      ok: true,
      asset: { sha256: VIDEO, type: 'mp4', name: 'cam.mp4' },
      sounds: [{ stream: 0 }, { stream: 1 }],
    });
  });

  it('is the tracks chosen at the import when there were some', () => {
    const { state, id } = silentVideo({ shape: shapeOf(3), sounds: { tracks: [1, 2], mix: true } });
    expect(soundOffer(state.timeline, id)).toMatchObject({
      ok: true,
      sounds: [{ stream: 1, streams: [1, 2] }],
    });
  });

  it('says why when the file has no sound track, or cannot be read', () => {
    const none = silentVideo({ shape: shapeOf(0) });
    expect(soundOffer(none.state.timeline, none.id)).toEqual({
      ok: false,
      why: 'This video has no sound track.',
    });
    const unknown = silentVideo({ shape: null });
    expect(soundOffer(unknown.state.timeline, unknown.id)).toMatchObject({ ok: false });
  });

  it('reads the file first when that has not been done', async () => {
    const { state, id } = silentVideo({ shape: null });
    expect(prepareOffer(state.timeline, id)).toBeInstanceOf(Promise);
    shapes.set(VIDEO, shapeOf(1));
    expect(prepareOffer(state.timeline, id)).toBeNull();
  });
});

describe('adding the video’s sound', () => {
  it('links the sound to the video as one step, and undo takes it away', () => {
    const { state, id } = silentVideo({ shape: shapeOf(2), sounds: { tracks: [], mix: false } });
    expect(soundClips(state)).toHaveLength(0);
    addVideoSound(state, id);
    expect(soundClips(state)).toHaveLength(2);
    expect(soundClips(state)[0]).toMatchObject({ source: { asset: { sha256: VIDEO } } });
    const link = state.timeline.links.find((candidate) => candidate.clips.includes(id))!;
    expect(link.clips).toHaveLength(3);
    // It has its sound now: nothing more is offered, and a second call changes nothing.
    expect(soundOffer(state.timeline, id)).toEqual({
      ok: false,
      why: 'This video has its sound already.',
    });
    addVideoSound(state, id);
    expect(soundClips(state)).toHaveLength(2);
    // One undo step, named like the other edits.
    expect(state.undo()).toMatch(/^Add the sound of /);
    expect(soundClips(state)).toHaveLength(0);
    expect(state.timeline.links.some((candidate) => candidate.clips.includes(id))).toBe(false);
    expect(soundOffer(state.timeline, id)).toMatchObject({ ok: true });
  });

  it('is in the clip menu: usable, then disabled with the reason', () => {
    const { state, id } = silentVideo({ shape: shapeOf(1) });
    const host = {
      state,
      split: () => {},
      rename: () => {},
      fileOf: () => null,
      revealMedia: () => {},
      prepare: () => null,
      rulerMenu: () => [],
    };
    const entry = () => clipMenu(host, id).find((candidate) => candidate.name === 'video-sound');
    expect(entry()).toMatchObject({ label: "Add the video's sound" });
    expect(entry()?.disabled).toBeUndefined();
    entry()!.run({} as MouseEvent);
    expect(soundClips(state)).toHaveLength(1);
    expect(entry()).toMatchObject({ disabled: true, tip: 'This video has its sound already.' });
    const playfield = state.timeline.video
      .flatMap((t) => t.clips)
      .find((c) => c.kind === 'playfield')!;
    expect(clipMenu(host, playfield.id).some((candidate) => candidate.name === 'video-sound')).toBe(
      false,
    );
  });
});
