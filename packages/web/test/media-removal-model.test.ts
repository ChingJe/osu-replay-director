import type { AssetUsage } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { describeRemoval } from '../src/studio/media/removal-model.ts';
import type { RemovalFile, RemovalInput } from '../src/studio/media/removal-model.ts';

const KEY = (n: number): string => String(n).repeat(64).slice(0, 64);
const LINK = (n: number): string => `link-${String(n).repeat(32).slice(0, 32)}`;

const COPY: RemovalFile = {
  sha256: KEY(1),
  name: 'logo.png',
  linked: false,
  copied: false,
  onDisk: 2048,
};
const LINKED: RemovalFile = {
  sha256: LINK(2),
  name: 'rec.mkv',
  linked: true,
  copied: false,
  onDisk: 0,
};
const LINKED_COPIED: RemovalFile = {
  sha256: LINK(3),
  name: 'voice.wav',
  linked: true,
  copied: true,
  onDisk: 4096,
};

const usage = (sha256: string, patch: Partial<AssetUsage> = {}): AssetUsage => ({
  sha256,
  projects: [],
  layoutPresets: [],
  queuedJobs: 0,
  unreadable: 0,
  ...patch,
});

const ask = (patch: Partial<RemovalInput>) =>
  describeRemoval({
    act: 'delete',
    files: [COPY],
    usage: [],
    held: new Set(),
    currentProjectId: null,
    ...patch,
  });

describe('what a removal from the library says', () => {
  it('tells the other projects and layout presets that use the file, with where, and leaves the open project out', () => {
    const facts = ask({
      currentProjectId: 'here',
      usage: [
        usage(COPY.sha256, {
          projects: [
            { id: 'here', name: 'This cut', title: 'Song', places: ['Intro'] },
            { id: 'other', name: 'Other cut', title: 'Song B', places: ['Intro', 'Outro'] },
          ],
          layoutPresets: [{ id: 'p', name: 'Showcase' }],
        }),
      ],
    });
    expect(facts.usersLead).toBe('Also used by 1 other project and 1 layout preset:');
    expect(facts.users.map((user) => [user.name, user.detail])).toEqual([
      ['Other cut', 'project · Song B · Intro, Outro'],
      ['Showcase', 'layout preset'],
    ]);
    expect(facts.affects).toBe('1 other project and 1 layout preset');
    expect(facts.offline).toContain('Media offline');
  });

  it('lists every user when no project is open (from the settings)', () => {
    const facts = ask({
      usage: [usage(COPY.sha256, { projects: [{ id: 'a', name: 'A', title: 'T' }] })],
    });
    expect(facts.usersLead).toBe('Used by 1 project:');
    expect(facts.users).toHaveLength(1);
  });

  it('tells the exports a newer version left from the jobs of the queue', () => {
    const only = ask({ usage: [usage(COPY.sha256, { keptJobs: 1 })] });
    expect(only.queued).toBeNull();
    expect(only.kept).toBe(
      '1 export left by a newer version of osu-replay-director uses it; it ends with a warning once that version makes it.',
    );
    const both = ask({ usage: [usage(COPY.sha256, { queuedJobs: 1, keptJobs: 2 })] });
    expect(both.queued).toBe('1 job in the export queue uses it; it ends with a warning.');
    expect(both.kept).toBe(
      '2 exports left by a newer version of osu-replay-director use it; they end with a warning once that version makes them.',
    );
  });

  it('says that uses may be missing, and why', () => {
    const note = 'The list of media files (media.json) is damaged, so any file may be in use.';
    expect(ask({ usage: [usage(COPY.sha256, { note })] }).unsure).toBe(note);
    expect(ask({ usage: [usage(COPY.sha256)] }).unsure).toBeNull();
  });

  it('says nothing about others when nothing else uses the file', () => {
    const facts = ask({ currentProjectId: 'here', usage: [usage(COPY.sha256)] });
    expect(facts).toMatchObject({
      usersLead: null,
      users: [],
      affects: null,
      offline: null,
      unlisted: null,
      queued: null,
      held: null,
    });
  });

  it('tells the export queue, the unreadable files and the files only the open studio holds', () => {
    const facts = ask({
      files: [COPY, LINKED],
      usage: [
        usage(COPY.sha256, { queuedJobs: 1 }),
        usage(LINKED.sha256, { queuedJobs: 2, unreadable: 1 }),
      ],
      held: new Set([LINKED.sha256]),
    });
    expect(facts.queued).toBe('3 jobs in the export queue use them; they end with a warning.');
    expect(facts.unlisted).toContain('1 file that could not be read');
    expect(facts.held).toContain('rec.mkv is still held by what is open in the studio');
    // A file a saved project names is told by its users, not as held.
    const named = ask({
      usage: [usage(COPY.sha256, { projects: [{ id: 'a', name: 'A', title: 'T' }] })],
      held: new Set([COPY.sha256]),
    });
    expect(named.held).toBeNull();
  });

  it('says what happens to the files: a copy goes to the trash, a link leaves the original', () => {
    expect(ask({}).fate).toEqual([
      'The file (2.0 KB) goes to the system’s trash, not deleted for good.',
    ]);
    expect(ask({ files: [COPY, COPY] }).fate[0]).toBe(
      'The 2 files (4.0 KB) go to the system’s trash, not deleted for good.',
    );
    expect(ask({ act: 'unlink', files: [LINKED] }).fate).toEqual([
      'The original file stays where it is.',
    ]);
    expect(ask({ act: 'unlink', files: [LINKED, LINKED_COPIED] }).fate).toEqual([
      'The original files stay where they are.',
      'The copy in the library (4.0 KB) goes to the system’s trash.',
    ]);
  });

  it('titles the question by what it takes away', () => {
    expect(ask({}).title).toBe('Delete “logo.png” from the library?');
    expect(ask({ files: [COPY, COPY] }).title).toBe('Delete 2 files from the library?');
    expect(ask({ act: 'unlink', files: [LINKED] }).title).toBe('Remove the link to “rec.mkv”?');
    expect(ask({ act: 'unlink', files: [LINKED, LINKED_COPIED] }).title).toBe('Remove 2 links?');
  });
});
