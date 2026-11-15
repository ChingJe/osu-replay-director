import type { AssetInfo, AssetUsage, MediaStatus } from '@ord/core';
import { describe, expect, it } from 'vitest';
import {
  actionState,
  actionTargets,
  affectedUsers,
  deleteKeyAction,
  firstDirection,
  libraryFiles,
  libraryTotals,
  skippedNote,
  unusedSummary,
  usedByText,
  visibleFiles,
} from '../src/studio/media-library/library-model.ts';
import type { ActionContext, LibraryFile } from '../src/studio/media-library/library-model.ts';

const HASH = (n: number): string => String(n).repeat(64).slice(0, 64);
const LINK = (n: number): string => `link-${String(n).repeat(32).slice(0, 32)}`;

const COPIED: AssetInfo = {
  sha256: HASH(1),
  type: 'png',
  name: 'logo.png',
  bytes: 2000,
  durationMs: null,
  lastUsedMs: 300,
};
const CONVERTED: AssetInfo = {
  sha256: HASH(2),
  type: 'mp4',
  name: 'phone.mp4',
  bytes: 9000,
  durationMs: 4000,
  converted: 'HEVC MOV → H.264 MP4',
  lastUsedMs: 100,
};
const LINKED: AssetInfo = {
  sha256: LINK(3),
  type: 'mkv',
  name: 'recording.mkv',
  bytes: 5_000_000,
  durationMs: 60_000,
  linked: true,
  lastUsedMs: 200,
};
const LINKED_COPIED: AssetInfo = {
  sha256: LINK(4),
  type: 'wav',
  name: 'voice.wav',
  bytes: 700,
  durationMs: 1000,
  linked: true,
  copied: true,
  lastUsedMs: 50,
};

const STATUS: Record<string, MediaStatus> = {
  [LINK(3)]: {
    key: LINK(3),
    state: 'offline',
    note: 'gone',
    displayPath: 'D:\\OBS\\recording.mkv',
    indexed: true,
    version: null,
  },
};
const status = (key: string): MediaStatus | null => STATUS[key] ?? null;

const usage = (sha256: string, projects: string[], presets: string[]): AssetUsage => ({
  sha256,
  projects: projects.map((name) => ({ id: `p-${name}`, name, title: 'T' })),
  layoutPresets: presets.map((name) => ({ id: `l-${name}`, name })),
  queuedJobs: 0,
  unreadable: 0,
});

const files = (): LibraryFile[] =>
  libraryFiles(
    [COPIED, CONVERTED, LINKED, LINKED_COPIED],
    [usage(HASH(1), ['Cut A', 'Cut B'], ['Showcase']), usage(LINK(3), ['Cut A'], [])],
    status,
  );
const byName = (name: string): LibraryFile => files().find((file) => file.name === name)!;
const ctx = (canAdd = true, copying: string[] = []): ActionContext => ({
  canAdd,
  copying: new Set(copying),
});

describe('the library rows', () => {
  it('say how the library holds each file and what it takes on disk', () => {
    expect(byName('logo.png')).toMatchObject({ storage: 'copied', kind: 'picture', onDisk: 2000 });
    expect(byName('phone.mp4')).toMatchObject({
      storage: 'converted',
      kind: 'video',
      convertedFrom: 'HEVC MOV → H.264 MP4',
    });
    // A linked file with no copy takes nothing; one with a copy takes the copy.
    expect(byName('recording.mkv')).toMatchObject({
      storage: 'linked',
      onDisk: 0,
      bytes: 5_000_000,
    });
    expect(byName('voice.wav')).toMatchObject({ storage: 'linked', onDisk: 700, copied: true });
    expect(byName('voice.wav').kind).toBe('sound');
  });

  it('mark a linked file whose original is missing as offline, with where it was', () => {
    expect(byName('recording.mkv')).toMatchObject({
      offline: true,
      path: 'D:\\OBS\\recording.mkv',
    });
    expect(byName('voice.wav').offline).toBe(false);
    expect(byName('logo.png').offline).toBe(false);
  });

  it('join the projects and layout presets that use each file', () => {
    expect(byName('logo.png').projects.map((p) => p.name)).toEqual(['Cut A', 'Cut B']);
    expect(byName('logo.png').layoutPresets.map((p) => p.name)).toEqual(['Showcase']);
    expect(usedByText(byName('logo.png'))).toBe('2 projects · 1 layout preset');
    expect(usedByText(byName('recording.mkv'))).toBe('1 project');
    expect(usedByText(byName('phone.mp4'))).toBeNull();
  });

  it('add up the disk the library takes', () => {
    expect(libraryTotals(files())).toEqual({ files: 4, bytes: 2000 + 9000 + 700 });
  });
});

describe('sorting and filtering', () => {
  const view = { filter: 'all' as const, search: '', key: 'name' as const, direction: 1 as const };
  const names = (list: LibraryFile[]): string[] => list.map((file) => file.name);

  it('sort by name, type, size and last used in either direction', () => {
    expect(names(visibleFiles(files(), view))).toEqual([
      'logo.png',
      'phone.mp4',
      'recording.mkv',
      'voice.wav',
    ]);
    expect(names(visibleFiles(files(), { ...view, key: 'size', direction: -1 }))).toEqual([
      'phone.mp4',
      'logo.png',
      'voice.wav',
      'recording.mkv',
    ]);
    expect(names(visibleFiles(files(), { ...view, key: 'last', direction: -1 }))).toEqual([
      'logo.png',
      'recording.mkv',
      'phone.mp4',
      'voice.wav',
    ]);
    expect(names(visibleFiles(files(), { ...view, key: 'type', direction: 1 }))).toEqual([
      'logo.png',
      'voice.wav',
      'phone.mp4',
      'recording.mkv',
    ]);
  });

  it('filter by kind and by a search of the name', () => {
    expect(names(visibleFiles(files(), { ...view, filter: 'video' }))).toEqual([
      'phone.mp4',
      'recording.mkv',
    ]);
    expect(names(visibleFiles(files(), { ...view, search: ' LOGO ' }))).toEqual(['logo.png']);
    expect(visibleFiles(files(), { ...view, search: 'nothing' })).toEqual([]);
  });

  it('start names and kinds from the top and sizes and dates from the largest', () => {
    expect([firstDirection('name'), firstDirection('type')]).toEqual([1, 1]);
    expect([firstDirection('size'), firstDirection('last')]).toEqual([-1, -1]);
  });
});

describe('a mixed selection', () => {
  const all = (): LibraryFile[] => files();

  it('takes the files each action fits and leaves out the rest', () => {
    const keys = (action: Parameters<typeof actionTargets>[0]): string[] =>
      actionTargets(action, all(), ctx()).map((file) => file.name);
    // Delete skips every linked file, even one the library also holds a copy of.
    expect(keys('delete')).toEqual(['logo.png', 'phone.mp4']);
    expect(keys('unlink')).toEqual(['recording.mkv', 'voice.wav']);
    // Copy needs a linked file that is there and not copied yet: neither of the two linked ones.
    expect(keys('copy')).toEqual([]);
    // Offline files cannot be added or shown.
    expect(keys('add')).toEqual(['logo.png', 'phone.mp4', 'voice.wav']);
    expect(keys('show')).toEqual(['logo.png', 'phone.mp4', 'voice.wav']);
  });

  it('copies a linked file that is there and not being copied', () => {
    const online = libraryFiles([{ ...LINKED, sha256: LINK(5) }], [], () => null);
    expect(actionTargets('copy', online, ctx())).toHaveLength(1);
    expect(actionTargets('copy', online, ctx(true, [LINK(5)]))).toEqual([]);
  });

  it('says how many an action applies to, and why it is off', () => {
    expect(actionState('delete', all(), ctx())).toMatchObject({
      enabled: true,
      count: 2,
      tip: 'Applies to 2 of the 4 selected',
    });
    expect(actionState('delete', [byName('logo.png')], ctx())).toMatchObject({
      enabled: true,
      tip: 'Delete from library (1)',
    });
    expect(actionState('delete', [byName('voice.wav')], ctx())).toEqual({
      enabled: false,
      count: 0,
      tip: 'Only for copied or converted files',
    });
    expect(actionState('show', [], ctx())).toMatchObject({
      enabled: false,
      tip: 'Select one or more files',
    });
  });

  it('turns Add to project off with no project, whatever is selected', () => {
    expect(actionState('add', [byName('logo.png')], ctx(false))).toEqual({
      enabled: false,
      count: 0,
      tip: 'Open a project to add files',
    });
    expect(actionState('add', [], ctx(false)).tip).toBe('Open a project to add files');
    expect(actionState('add', [byName('logo.png')], ctx(true)).enabled).toBe(true);
  });

  it('says how many were skipped, and what the Delete key does', () => {
    expect(skippedNote(0)).toBe('');
    expect(skippedNote(2)).toBe(' · 2 skipped');
    expect(deleteKeyAction([byName('recording.mkv'), byName('voice.wav')])).toBe('unlink');
    expect(deleteKeyAction([byName('recording.mkv'), byName('logo.png')])).toBe('delete');
    expect(deleteKeyAction([])).toBe('delete');
  });
});

describe('what a removal affects', () => {
  it('lists each project and layout preset once with the files it uses', () => {
    const users = affectedUsers([byName('logo.png'), byName('recording.mkv')]);
    expect(users).toEqual([
      { kind: 'project', id: 'p-Cut A', name: 'Cut A', files: ['logo.png', 'recording.mkv'] },
      { kind: 'project', id: 'p-Cut B', name: 'Cut B', files: ['logo.png'] },
      { kind: 'layoutPreset', id: 'l-Showcase', name: 'Showcase', files: ['logo.png'] },
    ]);
    expect(affectedUsers([byName('phone.mp4')])).toEqual([]);
  });
});

describe('the unused files', () => {
  it('add up what removing them frees and how many only forget a link', () => {
    expect(
      unusedSummary([
        { bytes: 1000, linked: false },
        { bytes: 0, linked: true },
        { bytes: 24, linked: false },
      ]),
    ).toEqual({ count: 3, freed: 1024, links: 1 });
    expect(unusedSummary([])).toEqual({ count: 0, freed: 0, links: 0 });
  });
});
