/**
 * The files the page keeps from removal (`pageAssetKeep`): a missed reference would take a
 * user's picture away, so every place that refers to files is covered: the kept projects' layouts
 * and thumbnails, anything else in the page's storage, and what an open studio holds (its undo history). The style profiles and the export queue are
 * kept by the main process (see the server's asset library tests).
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

vi.mock('../src/ipc.ts', () => ({ call: vi.fn() }));

const { keepWhileOpen, pageAssetKeep } = await import('../src/assets/asset-keep.ts');
const { addCustomElement, setOption } = await import('../src/studio/layout-edit.ts');
const { saveProject, settingsScenes } = await import('../src/studio/project.ts');
type StudioProject = import('../src/studio/project.ts').StudioProject;

const hash = (c: string): string => c.repeat(64);

/** A page storage in memory. */
function memory(entries: Record<string, string> = {}) {
  const data = new Map(Object.entries(entries));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  };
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
    presetId: null,
    edited: false,
    thumbnail: templateDesign(),
    thumbnailSource: { kind: 'project' },
    youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
  };
}

describe('the files the page keeps', () => {
  it('are none for an empty or disabled storage', () => {
    expect(pageAssetKeep(memory())).toEqual(new Set());
    expect(pageAssetKeep(null)).toEqual(new Set());
    const broken = {
      getItem: () => {
        throw new Error('disabled');
      },
      key: () => 'ord.projects',
      length: 1,
    };
    expect(pageAssetKeep(broken)).toEqual(new Set());
  });

  it("are those of every kept project's layout, in any scene", () => {
    const store = memory();
    saveProject('replay:1', project(withPicture(hash('a'))), store);
    const results = addCustomElement(defaultLayout(), 'video', 'results')!;
    saveProject(
      'replay:2',
      project(setOption(results.layout, results.id, 'file', hash('b'))),
      store,
    );
    expect(pageAssetKeep(store)).toEqual(new Set([hash('a'), hash('b')]));
  });

  it("are those of a kept project's thumbnail", () => {
    const store = memory();
    const image = newElement('image', 'picture', 'Picture') as Extract<
      ThumbnailElement,
      { type: 'image' }
    >;
    const thumbnail = templateDesign();
    thumbnail.elements.push({
      ...image,
      source: { sha256: hash('c'), type: 'png', name: 'me.png' },
    });
    saveProject('replay:3', { ...project(), thumbnail }, store);
    expect(pageAssetKeep(store)).toEqual(new Set([hash('c')]));
  });

  it("are those of the sound files on a kept project's time line", () => {
    const store = memory();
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
      loop: false,
    } as never);
    saveProject('replay:5', { ...base, timeline }, store);
    expect(pageAssetKeep(store)).toEqual(new Set([hash('d')]));
  });

  it('are those of anything else stored, whatever its shape', () => {
    const store = memory({
      // A shape this version does not know still keeps its files.
      'ord.someday': `{"files":{"x":"${hash('e')}"}}`,
    });
    expect(pageAssetKeep(store)).toEqual(new Set([hash('e')]));
  });

  it('are those an open studio can bring back with an undo, until it closes', () => {
    const state = newState(project());
    state.commit({ layout: withPicture(hash('f')) }, 'Add picture');
    state.commit({ layout: defaultLayout() }, 'Delete picture');
    // Saved without it, but one undo away.
    const store = memory();
    saveProject('replay:4', state.committed, store);
    expect(pageAssetKeep(store)).toEqual(new Set());
    const close = keepWhileOpen(() => state.projects);
    const again = keepWhileOpen(() => state.projects);
    expect(pageAssetKeep(store)).toEqual(new Set([hash('f')]));
    close();
    // Another open studio of the same state still keeps it.
    expect(pageAssetKeep(store)).toEqual(new Set([hash('f')]));
    again();
    expect(pageAssetKeep(store)).toEqual(new Set());
  });
});
