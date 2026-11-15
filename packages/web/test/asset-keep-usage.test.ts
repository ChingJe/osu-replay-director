/**
 * Who uses a file, as asked before it is taken away: the changes still waiting to be saved are
 * written first (a file just added to a project is named by no file until then), and the files
 * only what the page holds names are told apart from those a saved project or preset names.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  templateDesign,
} from '@ord/core';
import { keepWhileOpen, usageForRemoval } from '../src/project/asset-keep.ts';
import { addCustomElement, setOption } from '../src/project/layout-edit.ts';
import { flushProjects, saveProject } from '../src/project/project-files.ts';
import { settingsScenes } from '../src/project/project.ts';
import { newTimeline } from './project-fixtures.ts';

const hash = (c: string): string => c.repeat(64);

/** A page whose main process answers `assets.usage` with `usage` and saves what it is given, noting the calls in order. */
function page(calls: string[], saves: boolean): void {
  (globalThis as unknown as { window: unknown }).window = {
    ord: {
      invoke: async (channel: string) => {
        calls.push(channel);
        if (channel === 'assets.usage') {
          return {
            ok: true,
            value: [
              { sha256: hash('a'), projects: [], layoutPresets: [], queuedJobs: 0, unreadable: 0 },
            ],
          };
        }
        return saves
          ? { ok: true, value: null }
          : { ok: false, error: { code: 'WRITE_FAILED', message: 'no' } };
      },
    },
    addEventListener: () => {},
  };
}

function saveWithPicture(file: string): void {
  const added = addCustomElement(defaultLayout(), 'image')!;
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
      layout: setOption(added.layout, added.id, 'file', file),
      theme: null,
      scenes: settingsScenes({ scenes: DEFAULT_SCENE_STYLE }),
      timeline: newTimeline(),
      thumbnail: templateDesign(),
      youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
    },
    true,
  );
}

describe('the usage asked for before files are removed', () => {
  it('writes the project still waiting before the main process reads the projects, and tells what the page holds', async () => {
    const calls: string[] = [];
    page(calls, true);
    saveWithPicture(hash('a'));
    const stop = keepWhileOpen(() => ({ undo: [hash('b')] }));
    try {
      const { usage, held } = await usageForRemoval([hash('a'), hash('b'), hash('c')]);
      expect(usage).toHaveLength(1);
      // The pending project is written (a `projects.*` call) before the usage is read.
      const usageAt = calls.indexOf('assets.usage');
      expect(usageAt).toBeGreaterThan(0);
      expect(calls.slice(0, usageAt).some((channel) => channel.startsWith('projects.'))).toBe(true);
      // The project is written, so the main process names its file; only the open history is
      // the page's own, and an unrelated file is neither.
      expect(held).toEqual(new Set([hash('b')]));
    } finally {
      stop();
      await flushProjects();
    }
  });

  it('refuses, asking nothing, while something cannot be written', async () => {
    const calls: string[] = [];
    page(calls, false);
    saveWithPicture(hash('d'));
    await expect(usageForRemoval([hash('d')])).rejects.toThrow(/fix saving first/);
    expect(calls).not.toContain('assets.usage');
  });
});
