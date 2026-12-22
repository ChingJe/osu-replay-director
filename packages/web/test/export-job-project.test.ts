/** The project an export job without a playback starts from. */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { LayoutPreset, ProjectSummary } from '@ord/core';
import { openJobProject } from '../src/export/job-project.ts';
import { newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { rememberLayoutPreset, selectedLayoutPreset } from '../src/prefs/prefs-store.ts';
import { openProject } from '../src/project/project.ts';
import { startStudioProject } from '../src/layout-presets/project-start.ts';

/** The id of a replay: its file's hash after the source. */
const REPLAY = `imported:${'ab'.repeat(16)}`;

type Tracks = typeof DEFAULT_PRESET_TRACKS;

/** The first saved clip that has a box of its own. */
function movable(tracks: Tracks) {
  return tracks.video
    .flatMap((track) => ('clips' in track ? track.clips : []))
    .find((clip) => clip.transform.rect !== null)!;
}

/** The default tracks with the first box moved right by `dx`. */
function tracksMoved(dx: number): Tracks {
  const tracks = structuredClone(DEFAULT_PRESET_TRACKS) as Tracks;
  const rect = movable(tracks).transform.rect!;
  movable(tracks).transform.rect = { ...rect, x: rect.x + dx };
  return tracks;
}

/**
 * A page whose library has the layout preset "7" (the studio's choice; none when `chosen` is null) and a
 * log of what was read.
 */
function page(
  chosen: LayoutPreset | null,
  versions: ProjectSummary[] = [],
): { reads: string[]; gets: Array<{ id: string; peek?: boolean }> } {
  const reads: string[] = [];
  const gets: Array<{ id: string; peek?: boolean }> = [];
  const ord = {
    invoke: async (channel: string, request: { id: string; peek?: boolean }) => {
      // Keeping the settings is not what is looked at here, and no project is stored.
      if (channel.startsWith('settings.')) return { ok: true, value: null };
      if (channel === 'projects.list') return { ok: true, value: versions };
      if (channel === 'projects.get') {
        gets.push(request);
        return { ok: true, value: { status: 'missing' } };
      }
      if (channel !== 'layoutPresets.get') throw new Error(channel);
      reads.push(request.id);
      if (chosen === null) return { ok: false, error: { code: 'NOT_FOUND', message: 'gone' } };
      return { ok: true, value: { id: request.id, modifiedAt: 0, layoutPreset: chosen } };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord };
  rememberLayoutPreset({ id: 'layoutPreset:7', name: 'Studio choice' });
  return { reads, gets };
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

const xOf = (tracks: Tracks) => movable(tracks).transform.rect!.x;

describe('the project of a job for a replay never opened', () => {
  const studio = newLayoutPreset('Studio choice', { tracks: tracksMoved(10) }, '1.0.0', null);
  const own = newLayoutPreset('Own', { tracks: tracksMoved(90) }, '1.0.0', null);

  it('starts from the preset chosen in the studio when the job names no layout preset', async () => {
    const { reads } = page(studio);
    const opened = await openJobProject(REPLAY, DEFAULT_PREFS, undefined);
    expect(reads).toEqual(['7']);
    expect(xOf(opened.tracks!)).toBe(xOf(tracksMoved(10)));
    expect(opened.look.layoutPresetId).toBe('layoutPreset:7');
  });

  it('starts from the job’s own layout preset, and does not read the choice of the studio', async () => {
    const { reads } = page(studio);
    const opened = await openJobProject(REPLAY, DEFAULT_PREFS, own);
    expect(reads).toEqual([]);
    expect(xOf(opened.tracks!)).toBe(xOf(tracksMoved(90)));
    expect(opened.look.layoutPresetId).toBeNull();
  });
});

describe('the project of a job for a replay that has versions', () => {
  const version = (id: string, modifiedAt: number, hash = 'ab'.repeat(16)): ProjectSummary => ({
    id,
    meta: {
      name: id,
      plays: [{ kind: 'replay', hash }],
      title: 'Song',
      subtitle: 'Replay by Someone',
      beatmapMd5: null,
      durationMs: 1000,
      mediaCount: 0,
      createdAt: 0,
    },
    modifiedAt,
    bytes: 10,
    damaged: false,
  });

  it('reads the version saved last, without changing anything', async () => {
    const { gets } = page(null, [
      version('olderversion', 100),
      version('newerversion', 300),
      version('othersreplay', 900, 'cd'.repeat(16)),
      version('middleversio', 200),
    ]);
    await openJobProject(REPLAY, DEFAULT_PREFS, undefined);
    expect(gets).toEqual([{ id: 'newerversion', peek: true }]);
  });

  const newerOf = (modifiedAt: number, hash = 'ab'.repeat(16)): ProjectSummary => ({
    ...version('bynewerone12', modifiedAt),
    meta: null,
    damaged: true,
    newer: { plays: [{ kind: 'replay', hash }] },
  });

  it('is not made when a newer version saved the project last', async () => {
    page(null, [version('olderversion', 100), newerOf(200)]);
    await expect(openJobProject(REPLAY, DEFAULT_PREFS, undefined)).rejects.toThrow(
      'This project was made by a newer version of osu-replay-director. Update the app to open it.',
    );
  });

  it('is made when the newer version saved another play, or saved this one before', async () => {
    const { gets } = page(null, [
      version('olderversion', 100),
      newerOf(50),
      newerOf(900, 'cd'.repeat(16)),
    ]);
    await openJobProject(REPLAY, DEFAULT_PREFS, undefined);
    expect(gets).toEqual([{ id: 'olderversion', peek: true }]);
  });

  it('reads no project when the replay has none', async () => {
    const { gets } = page(null, [version('othersreplay', 900, 'cd'.repeat(16))]);
    await openJobProject(REPLAY, DEFAULT_PREFS, undefined);
    expect(gets).toEqual([]);
  });
});

describe('a choice that is gone', () => {
  it('is told but kept by a job, and forgotten once told by the studio', async () => {
    page(null);
    const job = await openJobProject(REPLAY, DEFAULT_PREFS, undefined);
    expect(job.notice).toContain('is not available');
    expect(selectedLayoutPreset()).not.toBeNull();
    const scenes = builtinSceneLooks();
    const studio = await startStudioProject(openProject(scenes), {
      scenes,
      autoPlay: false,
      prefs: DEFAULT_PREFS,
    });
    expect(studio.notice).toContain('is not available');
    expect(selectedLayoutPreset()).toBeNull();
  });
});

describe('the version a job for a replay starts from', () => {
  const version = (id: string, modifiedAt: number, shape?: 'vertical'): ProjectSummary => ({
    id: id.repeat(12),
    meta: {
      name: id,
      plays: [{ kind: 'replay', hash: 'ab'.repeat(16) }],
      title: 'Song',
      subtitle: 'Replay',
      beatmapMd5: null,
      durationMs: 1000,
      mediaCount: 0,
      createdAt: 0,
    },
    modifiedAt,
    bytes: 1,
    damaged: false,
    ...(shape === undefined ? {} : { shape }),
  });
  const read = async (...versions: ProjectSummary[]): Promise<string[]> => {
    const { gets } = page(null, versions);
    await openJobProject(REPLAY, DEFAULT_PREFS, undefined);
    return gets.map(({ id }) => id[0]!);
  };

  it('is the horizontal one edited last, and a vertical one when there is no other', async () => {
    expect(await read(version('a', 1), version('b', 2), version('c', 3, 'vertical'))).toEqual([
      'b',
    ]);
    expect(await read(version('c', 3, 'vertical'), version('d', 4, 'vertical'))).toEqual(['d']);
  });
});
