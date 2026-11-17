/**
 * The files the page keeps from removal (`pageAssetKeep`): what an open studio holds (its undo
 * history). The main process keeps the files the saved projects name by reading their text, so
 * every place of a project that refers to files must show up as a hash in the project's JSON
 * text: its layouts, its thumbnail and its time line's sound files. The layout presets, the
 * settings and the export queue are kept by the main process too (see the server's tests).
 */
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  newElement,
  templateDesign,
} from '@ord/core';
import type { ThumbnailElement, VideoLayout } from '@ord/core';
import { newState, newTimeline } from './project-fixtures.ts';

vi.mock('../src/ipc.ts', async (original) => ({
  ...(await original<typeof import('../src/ipc.ts')>()),
  call: vi.fn(),
}));

const { keepWhileOpen, pageAssetKeep } = await import('../src/project/asset-keep.ts');
const { addCustomElement, setOption } = await import('../src/project/layout-edit.ts');
const { settingsScenes } = await import('../src/project/project.ts');
type StudioProject = import('../src/project/project.ts').StudioProject;

const hash = (c: string): string => c.repeat(64);

/** The hashes the text of `project` holds: what the main process reads of a saved project. */
function savedHashes(saved: unknown): Set<string> {
  return new Set(JSON.stringify(saved).match(/[0-9a-f]{64}/g) ?? []);
}

function withPicture(file: string): VideoLayout {
  const added = addCustomElement(defaultLayout(), 'image')!;
  return setOption(added.layout, added.id, 'file', file);
}

function project(layout: VideoLayout = defaultLayout()): StudioProject {
  return {
    layout,
    theme: null,
    scenes: settingsScenes({ scenes: DEFAULT_SCENE_STYLE }),
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    layoutPresetId: null,
    edited: false,
    thumbnail: templateDesign(),
    media: [],
    thumbnailSource: { kind: 'project' },
    youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
  };
}

describe('the files a saved project names', () => {
  it('are those of its layout, in any scene', () => {
    expect(savedHashes(project(withPicture(hash('a'))))).toEqual(new Set([hash('a')]));
    const results = addCustomElement(defaultLayout(), 'video', 'results')!;
    expect(savedHashes(project(setOption(results.layout, results.id, 'file', hash('b'))))).toEqual(
      new Set([hash('b')]),
    );
  });

  it('are those of its thumbnail', () => {
    const image = newElement('image', 'picture', 'Picture') as Extract<
      ThumbnailElement,
      { type: 'image' }
    >;
    const thumbnail = templateDesign();
    thumbnail.elements.push({
      ...image,
      source: { sha256: hash('c'), type: 'png', name: 'me.png' },
    });
    expect(savedHashes({ ...project(), thumbnail })).toEqual(new Set([hash('c')]));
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
    state.commit({ layout: withPicture(hash('f')) }, 'Add picture');
    state.commit({ layout: defaultLayout() }, 'Delete picture');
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
