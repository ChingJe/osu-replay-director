/** The project an export job without a playback starts from. */
import { afterEach, describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { openJobProject } from '../src/export/job-project.ts';
import { newLayoutPreset } from '../src/layout-presets-ui/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs.ts';
import { rememberLayoutPreset, selectedLayoutPreset } from '../src/prefs-store.ts';
import { openProject, settingsScenes } from '../src/studio/project.ts';
import { startStudioProject } from '../src/studio/project-start.ts';

/** The id of a replay: its file's hash after the source. */
const REPLAY = `imported:${'ab'.repeat(16)}`;

function layoutMoved(dx: number) {
  const layout = defaultLayout();
  const element = layout.elements.find(
    (entry) => entry.type !== 'playfield' && entry.rect !== null,
  )!;
  element.rect = { ...element.rect!, x: element.rect!.x + dx };
  return layout;
}

/**
 * A page whose library has the layout preset "7" (the studio's choice; none when `chosen` is null) and a
 * log of what was read.
 */
function page(chosen: LayoutPreset | null): { reads: string[] } {
  const reads: string[] = [];
  const ord = {
    invoke: async (channel: string, request: { id: string }) => {
      // Keeping the settings is not what is looked at here, and no project is stored.
      if (channel.startsWith('settings.')) return { ok: true, value: null };
      if (channel === 'projects.get') return { ok: true, value: { status: 'missing' } };
      if (channel !== 'layoutPresets.get') throw new Error(channel);
      reads.push(request.id);
      if (chosen === null) return { ok: false, error: { code: 'NOT_FOUND', message: 'gone' } };
      return { ok: true, value: { id: request.id, modifiedAt: 0, layoutPreset: chosen } };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord };
  rememberLayoutPreset({ id: 'layoutPreset:7', name: 'Studio choice' });
  return { reads };
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

const xOf = (layout: ReturnType<typeof defaultLayout>) =>
  layout.elements.find((entry) => entry.type !== 'playfield' && entry.rect !== null)!.rect!.x;

describe('the project of a job for a replay never opened', () => {
  const studio = newLayoutPreset('Studio choice', { layout: layoutMoved(10) }, '1.0.0', null);
  const own = newLayoutPreset('Own', { layout: layoutMoved(90) }, '1.0.0', null);

  it('starts from the preset chosen in the studio when the job names no layout preset', async () => {
    const { reads } = page(studio);
    const opened = await openJobProject(REPLAY, DEFAULT_PREFS, undefined);
    expect(reads).toEqual(['7']);
    expect(xOf(opened.look.layout)).toBe(xOf(layoutMoved(10)));
    expect(opened.look.layoutPresetId).toBe('layoutPreset:7');
  });

  it('starts from the job’s own layout preset, and does not read the choice of the studio', async () => {
    const { reads } = page(studio);
    const opened = await openJobProject(REPLAY, DEFAULT_PREFS, own);
    expect(reads).toEqual([]);
    expect(xOf(opened.look.layout)).toBe(xOf(layoutMoved(90)));
    expect(opened.look.layoutPresetId).toBeNull();
  });
});

describe('a choice that is gone', () => {
  it('is told but kept by a job, and forgotten once told by the studio', async () => {
    page(null);
    const job = await openJobProject(REPLAY, DEFAULT_PREFS, undefined);
    expect(job.notice).toContain('is not available');
    expect(selectedLayoutPreset()).not.toBeNull();
    const scenes = settingsScenes(DEFAULT_PREFS.export);
    const studio = await startStudioProject(openProject(scenes), {
      scenes,
      prefs: DEFAULT_PREFS,
    });
    expect(studio.notice).toContain('is not available');
    expect(selectedLayoutPreset()).toBeNull();
  });
});
