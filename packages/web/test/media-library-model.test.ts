import type { AssetInfo, AssetUsage, MediaStatus } from '@ord/core';
import { describe, expect, it } from 'vitest';
import {
  actionState,
  actionTargets,
  deleteKeyAction,
  firstDirection,
  libraryFiles,
  libraryTotals,
  skippedNote,
  unusedSummary,
  usedByText,
  visibleFiles,
} from '../src/studio/media-library/model.ts';
import type { ActionContext, LibraryFile } from '../src/studio/media-library/model.ts';
import { lengthText, sizeCell, splitName, usedByCell } from '../src/studio/media-library/cells.ts';
import type { KeepJudgement } from '../src/project/asset-keep.ts';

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
    // By the size shown (the file's own), not by what the library holds of it.
    expect(names(visibleFiles(files(), { ...view, key: 'size', direction: -1 }))).toEqual([
      'recording.mkv',
      'phone.mp4',
      'logo.png',
      'voice.wav',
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

describe('the unused files', () => {
  const copy = (bytes: number) => ({ bytes, linked: false });
  const link = { bytes: 0, linked: true };

  it('go to the trash, and of a link only the link goes', () => {
    expect(unusedSummary([copy(1000), link, copy(24)])).toEqual({
      copies: 2,
      links: 1,
      fate: [
        'The 2 files (1.0 KB) go to the system’s trash, not deleted for good.',
        'One link is removed; the original file stays where it is.',
      ],
    });
    expect(unusedSummary([copy(1024)]).fate).toEqual([
      'The file (1.0 KB) goes to the system’s trash, not deleted for good.',
    ]);
    expect(unusedSummary([link, link]).fate).toEqual([
      '2 links are removed; the original files stay where they are.',
    ]);
  });
});

const KEEP: KeepJudgement = {
  files: [{ sha256: HASH(2), name: 'phone.mp4', bytes: 9000, linked: false }],
  kept: new Map([
    [LINK(4), { sha256: LINK(4), reason: 'recent', sinceMs: 1_000_000, untilMs: 1_600_000 }],
    [HASH(5), { sha256: HASH(5), reason: 'used', sinceMs: null, untilMs: null }],
  ]),
  held: new Set([HASH(5)]),
};

describe('what the cells say', () => {
  const file = (patch: Partial<LibraryFile>): LibraryFile => ({ ...byName('logo.png'), ...patch });

  it('reads the length in milliseconds: a 46-minute video is 46:xx, not 0.0 s', () => {
    expect(lengthText(file({ lengthMs: 46 * 60_000 + 12_000 }))).toBe('46:12');
    expect(lengthText(file({ lengthMs: 3500 }))).toBe('3.5 s');
    expect(lengthText(file({ lengthMs: 0 }))).toBe('0.0 s');
    expect(lengthText(file({ lengthMs: null }))).toBe('—');
    // The rows built from the library's records carry the length through as it is.
    expect(lengthText(byName('recording.mkv'))).toBe('1:00');
  });

  it('shows the file’s own size for every file, and marks a link as not held by the library', () => {
    expect(sizeCell(byName('logo.png'))).toEqual({ text: '2.0 KB', tip: null });
    expect(sizeCell(byName('recording.mkv'))).toEqual({
      text: '4.8 MB',
      tip: 'Linked · not in the library',
    });
    // A linked file the library also copied is held, so it is not marked.
    expect(sizeCell(byName('voice.wav')).tip).toBeNull();
    // The library's own total still counts only what it holds.
    expect(libraryTotals(files()).bytes).toBe(2000 + 9000 + 700);
  });

  it('keeps the end of a long name, so that copies differ', () => {
    const [a, b] = ['Sample Artist - Sample Title (2).mp4', 'Sample Artist - Sample Title (3).mp4'];
    expect(`${splitName(a!).head}${splitName(a!).tail}`).toBe(a);
    expect(splitName(a!).tail).not.toBe(splitName(b!).tail);
    expect(splitName(a!).tail.endsWith('(2).mp4')).toBe(true);
    expect(splitName('logo.png')).toEqual({ head: 'logo.png', tail: '' });
  });
});

describe('Used by and the removal of the unused files judge as one', () => {
  const rows = (): LibraryFile[] =>
    libraryFiles(
      [COPIED, CONVERTED, LINKED, LINKED_COPIED, { ...COPIED, sha256: HASH(5), name: 'held.png' }],
      [usage(HASH(1), ['Cut A'], [])],
      status,
      KEEP,
    );
  const cell = (name: string, now = 1_300_000): string =>
    usedByCell(
      rows().find((row) => row.name === name)!,
      now,
    ).text;

  it('call exactly the files the removal takes Unused', () => {
    const unused = rows().filter((row) => usedByCell(row, 0).text === 'Unused');
    expect(unused.map((row) => row.key)).toEqual(KEEP.files.map((entry) => entry.sha256));
  });

  it('never call a file Unused that the removal keeps, and say why', () => {
    expect(cell('voice.wav')).toBe('Kept 5 more min');
    expect(
      usedByCell(
        rows().find((row) => row.name === 'voice.wav')!,
        1_300_000,
      ).tip,
    ).toContain('Added or used 5 min ago');
    expect(cell('held.png')).toBe('Open project’s history');
    // Not judged (the judgement could not be read): no claim either way.
    const unknown = libraryFiles([COPIED], [], status, null);
    expect(usedByCell(unknown[0]!, 0).text).toBe('—');
  });

  it('count a kept file’s minutes down and never below one while time is left', () => {
    expect(cell('voice.wav', 1_599_000)).toBe('Kept 1 more min');
    expect(cell('voice.wav', 1_000_000)).toBe('Kept 10 more min');
  });

  it('tell a file only the queue names, and one something else names', () => {
    const queued = libraryFiles(
      [{ ...COPIED, sha256: HASH(6) }],
      [{ ...usage(HASH(6), [], []), queuedJobs: 2 }],
      status,
      {
        ...KEEP,
        files: [],
        kept: new Map([
          [HASH(6), { sha256: HASH(6), reason: 'used', sinceMs: null, untilMs: null }],
        ]),
      },
    );
    expect(usedByCell(queued[0]!, 0).text).toBe('Export queue');
    const other = libraryFiles([{ ...COPIED, sha256: HASH(7) }], [], status, {
      ...KEEP,
      files: [],
      kept: new Map([[HASH(7), { sha256: HASH(7), reason: 'used', sinceMs: null, untilMs: null }]]),
    });
    expect(usedByCell(other[0]!, 0).text).toBe('In use');
  });

  describe('kept by copies of files this version could not use', () => {
    const LEFT = 'Remove unused files leaves it.';
    const ONE =
      'Once you move that copy to another folder, it no longer counts as using this file.';
    const MORE =
      'Once you move those copies to another folder, they no longer count as using this file.';
    const cellOf = (over: Partial<AssetUsage>) => {
      const [row] = libraryFiles(
        [{ ...COPIED, sha256: HASH(8) }],
        [{ ...usage(HASH(8), [], []), ...over }],
        status,
        {
          ...KEEP,
          files: [],
          kept: new Map([
            [HASH(8), { sha256: HASH(8), reason: 'used', sinceMs: null, untilMs: null }],
          ]),
        },
      );
      return usedByCell(row!, 0);
    };

    it.each<[string, Partial<AssetUsage>, string, string]>([
      [
        'exports in no named copy',
        { keptJobs: 1 },
        'Kept exports',
        `Exports that this version cannot read use it. ${LEFT}`,
      ],
      [
        'one copy of the queue',
        { keptJobs: 2, keptIn: { exports: ['q.damaged'] } },
        'Kept exports',
        `Exports that this version cannot read use it: q.damaged in the app’s settings folder. ${ONE} ${LEFT}`,
      ],
      [
        'three copies of the queue',
        { keptJobs: 3, keptIn: { exports: ['q.newer', 'q.damaged', 'q.damaged-2'] } },
        'Kept exports',
        `Exports that this version cannot read use it: q.newer, q.damaged and q.damaged-2 in the app’s settings folder. ${MORE} ${LEFT}`,
      ],
      [
        'five copies of the queue',
        { keptJobs: 5, keptIn: { exports: ['a', 'b', 'c', 'd', 'e'] } },
        'Kept exports',
        `Exports that this version cannot read use it: a, b, c and 2 more in the app’s settings folder. ${MORE} ${LEFT}`,
      ],
      [
        'a copy of a layout preset',
        { keptIn: { layoutPresets: ['look.json.v1-backup'] } },
        'Kept layout preset',
        `A copy kept of a layout preset uses it: look.json.v1-backup in the layout-presets folder of the library. ${ONE} ${LEFT}`,
      ],
      [
        'one copy of a project',
        { keptIn: { projects: ['abc.json.damaged'] } },
        'Kept project',
        `A copy kept of a project file uses it: abc.json.damaged in the projects folder of the library. ${ONE} ${LEFT}`,
      ],
      [
        'two copies of projects',
        { keptIn: { projects: ['abc.json.damaged', 'def.json.v1-backup'] } },
        'Kept projects',
        `Copies kept of project files use it: abc.json.damaged and def.json.v1-backup in the projects folder of the library. ${MORE} ${LEFT}`,
      ],
      [
        'a copy of the settings',
        { keptIn: { settings: ['settings.json.damaged'] } },
        'Kept settings',
        `A copy kept of the settings uses it: settings.json.damaged in the library folder. ${ONE} ${LEFT}`,
      ],
      [
        'copies of the queue and of a project',
        { keptJobs: 1, keptIn: { exports: ['q.damaged'], projects: ['abc.json.damaged'] } },
        'Kept copies',
        `Exports that this version cannot read use it: q.damaged in the app’s settings folder. A copy kept of a project file uses it: abc.json.damaged in the projects folder of the library. ${MORE} ${LEFT}`,
      ],
      [
        'exports in no named copy and a copy of a project',
        { keptJobs: 1, keptIn: { projects: ['abc.json.damaged'] } },
        'Kept copies',
        `Exports that this version cannot read use it. A copy kept of a project file uses it: abc.json.damaged in the projects folder of the library. ${LEFT}`,
      ],
    ])('says so of %s', (_case, over, text, tip) => {
      expect(cellOf(over)).toEqual({ text, muted: true, tip });
    });

    it('does not offer to let go of a file that the settings in use name too', () => {
      const keptIn = { settings: ['settings.json.damaged'] };
      expect(cellOf({ unreadable: 1, keptIn }).text).toBe('In use');
    });
  });

  it('say why it cannot be told whether a file is used', () => {
    const note = 'The list of media files (media.json) is damaged, so any file may be in use.';
    const kept = { sha256: HASH(8), reason: 'used', sinceMs: null, untilMs: null, note } as const;
    const [row] = libraryFiles([{ ...COPIED, sha256: HASH(8) }], [], status, {
      ...KEEP,
      files: [],
      kept: new Map([[HASH(8), kept]]),
    });
    expect(usedByCell(row!, 0)).toEqual({
      text: 'May be in use',
      muted: true,
      tip: `${note} Remove unused files leaves it.`,
    });
  });

  it('say who uses a file when saved projects name it, whatever the judgement says', () => {
    expect(cell('logo.png')).toBe('1 project');
  });
});
