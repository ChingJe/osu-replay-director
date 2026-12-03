/**
 * The files the page keeps from removal (`pageAssetKeep`): what an open studio holds (its undo
 * history). The main process keeps the files the saved projects name by reading their text, so
 * every place of a project that refers to files must show up as a hash in the project's JSON
 * text: its element clips, its thumbnail and its time line's sound files. The layout presets, the
 * settings and the export queue are kept by the main process too (see the server's tests).
 */
import { builtinSceneLooks } from '@ord/core';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_YOUTUBE_TEMPLATES, newElement, newThumbnailDesign } from '@ord/core';
import type { ThumbnailElement } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { newState, newTimeline, SKIN_LOOK, withElement } from './project-fixtures.ts';

vi.mock('../src/ipc.ts', async (original) => ({
  ...(await original<typeof import('../src/ipc.ts')>()),
  call: vi.fn(),
}));

const { keepWhileOpen, pageAssetKeep } = await import('../src/project/asset-keep.ts');
type StudioProject = import('../src/project/project.ts').StudioProject;

const hash = (c: string): string => c.repeat(64);
const FRAME = { x: 0, y: 0, scale: 1 };

/** The hashes the text of `project` holds: what the main process reads of a saved project. */
function savedHashes(saved: unknown): Set<string> {
  return new Set(JSON.stringify(saved).match(/[0-9a-f]{64}/g) ?? []);
}

function project(timeline: EditTimeline = newTimeline()): StudioProject {
  return {
    theme: null,
    scenes: builtinSceneLooks(),
    timeline,
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: newThumbnailDesign(),
    media: [],
    youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
  };
}

describe('the files a saved project names', () => {
  it('are those of the element clips on its time line', () => {
    const picture = withElement(newTimeline(), 'image', hash('a')).timeline;
    expect(savedHashes(project(picture))).toEqual(new Set([hash('a')]));
    const video = withElement(newTimeline(), 'video', hash('b')).timeline;
    expect(savedHashes(project(video))).toEqual(new Set([hash('b')]));
  });

  it('are those of its thumbnail', () => {
    const image = newElement('image', 'picture', 'Picture') as Extract<
      ThumbnailElement,
      { type: 'image' }
    >;
    const thumbnail = newThumbnailDesign();
    thumbnail.layers.push({
      ...image,
      source: { sha256: hash('c'), type: 'png', name: 'me.png' },
    });
    expect(savedHashes({ ...project(), thumbnail })).toEqual(new Set([hash('c')]));
  });

  it('are those of the pictures a clip or the thumbnail shows as the player', () => {
    const timeline = withElement(newTimeline(), 'playerInfo').timeline;
    const clip = elementClipsOf(timeline).find((entry) => entry.type === 'playerInfo')!;
    clip.player = {
      avatar: { asset: { sha256: hash('7'), type: 'png', name: 'me.png' }, frame: FRAME },
    };
    const thumbnail = { ...newThumbnailDesign() };
    thumbnail.player = {
      avatar: { asset: { sha256: hash('8'), type: 'webp', name: 'you.webp' }, frame: FRAME },
    };
    expect(savedHashes({ ...project(timeline), thumbnail })).toEqual(
      new Set([hash('7'), hash('8')]),
    );
    // A picture switched off names no file.
    clip.player = { avatar: { asset: null, frame: FRAME } };
    expect(savedHashes(project(timeline))).toEqual(new Set());
  });

  it('are those of the sound files on its time line', () => {
    const base = project();
    const timeline = structuredClone(base.timeline);
    timeline.audio[0]!.clips.push({
      id: 'sound-1',
      kind: 'media',
      start: 0,
      disabled: false,
      name: null,
      gainDb: 0,
      fadeInMs: 0,
      fadeOutMs: 0,
      volume: [],
      source: { kind: 'asset', asset: { sha256: hash('d'), type: 'wav', name: 'voice.wav' } },
      inPoint: 0,
      duration: 1000,
      stream: 0,
      loop: false,
      speed: 1,
      keepPitch: true,
    } as never);
    expect(savedHashes({ ...base, timeline })).toEqual(new Set([hash('d')]));
  });
});

describe('the files the page keeps', () => {
  it('are none when nothing is open', () => {
    expect(pageAssetKeep()).toEqual(new Set());
  });

  it('are named by their link key as well as by their hash, so that cleaning up never forgets a linked file in use', () => {
    const link = `link-${'a'.repeat(32)}`;
    const close = keepWhileOpen(() => ({ clip: { file: link }, other: [hash('e')] }));
    expect(pageAssetKeep()).toEqual(new Set([link, hash('e')]));
    close();
  });

  it('are those an open studio can bring back with an undo, until it closes', () => {
    const state = newState(project());
    const bare = state.timeline;
    state.commit({ timeline: withElement(bare, 'image', hash('f')).timeline }, 'Add picture');
    state.commit({ timeline: bare }, 'Delete picture');
    // Saved without it, but one undo away.
    expect(savedHashes(state.committed)).toEqual(new Set());
    const close = keepWhileOpen(() => state.projects);
    const again = keepWhileOpen(() => state.projects);
    expect(pageAssetKeep()).toEqual(new Set([hash('f')]));
    close();
    // Another open studio of the same state still keeps it.
    expect(pageAssetKeep()).toEqual(new Set([hash('f')]));
    again();
    expect(pageAssetKeep()).toEqual(new Set());
  });
});
