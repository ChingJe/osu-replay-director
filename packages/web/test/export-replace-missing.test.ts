/**
 * "Replace file…" in the warning before an export: the project may change while the file is being
 * chosen, and what was done to it meanwhile stays.
 */
import { builtinSceneChoices } from '@ord/core';
import type { AssetInfo } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES, elementClipsOf } from '@ord/core/edit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { quietFor } from '../../../test-support/timing.ts';
import type { ExportDialogHost } from '../src/export-ui/export-dialog.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

const MISSING = 'a'.repeat(64);
const PICTURE = 'b'.repeat(64);
const asset = (sha256: string, name: string) =>
  ({ sha256, type: 'png', name, bytes: 1, durationMs: null }) as unknown as AssetInfo;
const CHOSEN = asset(PICTURE, 'logo.png');

const call = vi.hoisted(() => vi.fn());
const openExportDialog = vi.hoisted(() => vi.fn());
const showToast = vi.hoisted(() => vi.fn());
vi.mock('../src/ipc.ts', () => ({ call, onEvent: vi.fn(), IpcCallError: class extends Error {} }));
vi.mock('../src/export-ui/export-dialog.ts', () => ({ openExportDialog }));
vi.mock('../src/export/build-job.ts', () => ({ buildExportJob: () => ({ made: 'job' }) }));
vi.mock('../src/ui/toast.ts', () => ({ showToast }));
vi.mock('../src/assets/asset-catalogue.ts', () => ({
  assetName: () => 'logo.png',
  assetType: () => 'png',
  hasAsset: () => true,
  knownAssets: () =>
    new Map([
      [PICTURE, CHOSEN],
      [MISSING, asset(MISSING, 'old.png')],
    ]),
  mediaLengths: () => new Map(),
  refreshAssets: async () => new Map(),
  rememberAsset: vi.fn(),
}));
vi.mock('../src/assets/audio-files.ts', () => ({
  audioProblem: async () => null,
  isAudioType: () => false,
}));
vi.mock('../src/assets/media-shape.ts', () => ({
  mediaShape: async () => ({ width: 800, height: 600, durationMs: null, soundTracks: 0 }),
}));

const { openProjectExport } = await import('../src/export-ui/export-host.ts');
const { placeFile } = await import('../src/studio/library/place-file.ts');

const project = (): StudioProject => ({
  scenes: {} as StudioProject['scenes'],
  timeline: newTimeline(),
  inOut: { in: null, out: null },
  loudness: null,
  ...SKIN_LOOK,
  layoutPresetId: null,
  thumbnail: {} as StudioProject['thumbnail'],
  media: [],
  youtube: {} as StudioProject['youtube'],
});

const place = (state: StudioState, sha256: string) =>
  placeFile(state, sha256, {
    playhead: 0,
    drop: null,
    params: {
      rules: DEFAULT_TIMELINE_RULES,
      cards: builtinSceneChoices(),
      gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
    },
    pictureMs: 5000,
  });

const filesOf = (state: StudioState): unknown[] =>
  elementClipsOf(state.committed.timeline)
    .map((clip) => clip.options.file)
    .filter((file) => file === MISSING || file === PICTURE);

/** A project that shows the missing file, and the dialog's host over it. */
async function open(): Promise<{ state: StudioState; host: ExportDialogHost }> {
  const state = newState(project());
  expect((await place(state, MISSING)).ok).toBe(true);
  await openProjectExport({ state, stillOpen: () => true, prefs: {} } as never);
  const host = openExportDialog.mock.calls[0]!.find(
    (given: unknown): given is ExportDialogHost =>
      given !== null && typeof given === 'object' && 'replace' in given,
  );
  return { state, host: host! };
}

beforeEach(() => vi.clearAllMocks());

describe('replacing a missing file before an export', () => {
  it('keeps a clip that was placed while the file was being chosen', async () => {
    const { state, host } = await open();
    call.mockImplementation(async () => {
      expect((await place(state, PICTURE)).ok).toBe(true);
      return CHOSEN;
    });
    expect(await host.replace(MISSING)).toEqual({ made: 'job' });
    expect(filesOf(state)).toEqual([PICTURE, PICTURE]);
    expect(state.undoLabel).toBe('Replace file');
  });

  it('waits for the edit in progress, and keeps it', async () => {
    const { state, host } = await open();
    call.mockResolvedValue(CHOSEN);
    state.previewEdit({ op: 'move', clips: ['results'], delta: 1000, alone: false });
    const replaced = host.replace(MISSING);
    await quietFor(250);
    expect(state.dragging).toBe(true);
    expect(filesOf(state)).toEqual([MISSING]);
    state.finish('Move clips');
    const moved = state.committed.timeline.video.flatMap((track) => track.clips);
    await replaced;
    const now = state.committed.timeline.video.flatMap((track) => track.clips);
    expect(now.map((clip) => clip.start)).toEqual(moved.map((clip) => clip.start));
    expect(filesOf(state)).toEqual([PICTURE]);
  });

  it('changes nothing of another version that was opened meanwhile, and says so', async () => {
    const { state, host } = await open();
    const other = { ...state.committed };
    call.mockImplementation(async () => {
      state.reset(other);
      return CHOSEN;
    });
    expect(await host.replace(MISSING)).toBeNull();
    expect(state.committed).toBe(other);
    expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/another version/), 'warning');
  });
});
