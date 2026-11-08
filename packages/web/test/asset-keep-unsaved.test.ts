/**
 * The files the page keeps from removal while it holds changes it could not write: the main
 * process reads only the files, so the page names them itself, and refuses to tell which files
 * nothing uses while something is not written.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  templateDesign,
} from '@ord/core';
import { pageAssetKeep, removeUnusedAssets, unusedAssetSize } from '../src/project/asset-keep.ts';
import { loadPrefs, savePrefs } from '../src/prefs/prefs-store.ts';
import { addCustomElement, setOption } from '../src/project/layout-edit.ts';
import { flushProjects, saveProject } from '../src/project/project-files.ts';
import { settingsScenes } from '../src/project/project.ts';
import { newTimeline } from './project-fixtures.ts';

const hash = (c: string): string => c.repeat(64);

function failingPage(calls: string[] = []): void {
  (globalThis as unknown as { window: unknown }).window = {
    ord: {
      invoke: async (channel: string) => {
        calls.push(channel);
        return { ok: false, error: { code: 'WRITE_FAILED', message: 'no' } };
      },
    },
    addEventListener: () => {},
  };
}

describe('the files the page keeps while it holds unwritten changes', () => {
  it('are those a project that could not be written uses, and those of the settings in memory', async () => {
    failingPage();
    const added = addCustomElement(defaultLayout(), 'image')!;
    const layout = setOption(added.layout, added.id, 'file', hash('a'));
    saveProject(
      '111111111111',
      {
        name: 'T',
        plays: [{ kind: 'auto', md5: '1'.repeat(32) }],
        title: 'T',
        subtitle: 'S',
        beatmapMd5: null,
        durationMs: 0,
        mediaCount: 0,
        createdAt: 0,
      },
      {
        layout,
        theme: null,
        scenes: settingsScenes({ scenes: DEFAULT_SCENE_STYLE }),
        timeline: newTimeline(),
        thumbnail: templateDesign(),
        youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
      },
      true,
    );
    await flushProjects();
    expect(pageAssetKeep()).toEqual(new Set([hash('a')]));
    savePrefs({
      ...loadPrefs(),
      export: { ...loadPrefs().export, output: { folder: null, fileNameTemplate: hash('b') } },
    });
    expect(pageAssetKeep()).toEqual(new Set([hash('a'), hash('b')]));
  });

  it('are not removed from under it: no removal of unused files while something cannot be written', async () => {
    const calls: string[] = [];
    failingPage(calls);
    await expect(removeUnusedAssets()).rejects.toThrow(/fix saving first/);
    await expect(unusedAssetSize()).rejects.toThrow(/Not saved/);
    // Nothing was asked of the main process that could remove a file.
    expect(calls.filter((call) => call.startsWith('assets.'))).toEqual([]);
  });
});
