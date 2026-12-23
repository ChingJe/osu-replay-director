/**
 * What the confirmation of taking files out of the library says, as plain data: who else uses
 * the files, what the export queue will meet, and what happens to the files themselves. The
 * Media tab and the media library window ask the same question for Delete and Remove link, so
 * they share this; `library-removal.ts` draws it.
 */

import type { AssetUsage, KeptCopies } from '@ord/core';
import { formatBytes, plural } from '../../text-format.ts';
import { exportCopiesText, otherCopies } from './kept-copies.ts';

/** Delete a copy from the library (to the system's trash), or remove a linked file's link. */
export type RemovalAct = 'delete' | 'unlink';

/** What is said of a beatmap's video the user takes out: placing the beatmap's video again brings it back. */
export const BEATMAP_VIDEO_COMES_BACK = 'It comes back when the beatmap’s video is placed again.';

/** A file the user is taking out of the library. */
export interface RemovalFile {
  /** The SHA-256 of a copy, or the `link-…` key of a linked file. */
  readonly sha256: string;
  readonly name: string;
  readonly linked: boolean;
  /** A linked file the library also holds a copy of. */
  readonly copied: boolean;
  /** What the library holds of it on disk (nothing for a link with no copy). */
  readonly onDisk: number;
}

/** A project or layout preset that uses some of the files, with where. */
export interface RemovalUser {
  readonly kind: 'project' | 'layoutPreset';
  readonly id: string;
  readonly name: string;
  /** `project · Song title · Intro, Outro`: what it is and where it uses the files. */
  readonly detail: string;
}

/** What the confirmation says. */
export interface RemovalFacts {
  readonly title: string;
  readonly confirmLabel: string;
  /** "Also used by 2 other projects and 1 layout preset:"; null when no other uses the files. */
  readonly usersLead: string | null;
  readonly users: readonly RemovalUser[];
  /** "2 other projects and 1 layout preset": who is left with Media offline; null when none. */
  readonly affects: string | null;
  /** What the users meet: null when none uses the files. */
  readonly offline: string | null;
  /** Files that cannot be read as a project or layout preset that name them, as a sentence; null for none. */
  readonly unlisted: string | null;
  /** Why uses may be missing above, as a sentence; null when none can be. */
  readonly unsure: string | null;
  /** The export queue, as a sentence; null when no job uses the files. */
  readonly queued: string | null;
  /** The exports this version cannot read and the copies kept of other files, as sentences; null when none uses the files. */
  readonly kept: string | null;
  /** The files only what the page holds names (an open studio's history), as a sentence; null for none. */
  readonly held: string | null;
  /** What happens to the files themselves, one sentence each. */
  readonly fate: readonly string[];
}

/** What `describeRemoval` is told. */
export interface RemovalInput {
  readonly act: RemovalAct;
  readonly files: readonly RemovalFile[];
  /** Who uses the files, with where (`assets.usage` with places). */
  readonly usage: readonly AssetUsage[];
  /** The files only what the page itself holds names (see `usageForRemoval`). */
  readonly held: ReadonlySet<string>;
  /** The project the confirmation is asked from, whose uses the checkbox covers; null for none. */
  readonly currentProjectId: string | null;
}

/** Most places told for one user before "…". */
const MAX_PLACES = 3;

const wordFor = <T extends string>(count: number, one: T, many: T): T => (count === 1 ? one : many);

/** "2 projects and 1 layout preset" ("2 other projects" when the current project is left out). */
function usersText(projects: number, presets: number, other: boolean): string {
  return [
    projects > 0 ? plural(projects, other ? 'other project' : 'project') : null,
    presets > 0 ? plural(presets, 'layout preset') : null,
  ]
    .filter((part) => part !== null)
    .join(' and ');
}

/** The projects (but the current one) and layout presets that use any of the files, with where. */
function usersOf(input: RemovalInput): RemovalUser[] {
  const names = new Map(input.files.map((file) => [file.sha256, file.name]));
  const found = new Map<
    string,
    {
      kind: RemovalUser['kind'];
      id: string;
      name: string;
      title: string;
      places: Set<string>;
      files: Set<string>;
    }
  >();
  for (const entry of input.usage) {
    const file = names.get(entry.sha256);
    if (file === undefined) continue;
    for (const [kind, list] of [
      ['project', entry.projects],
      ['layoutPreset', entry.layoutPresets],
    ] as const) {
      for (const user of list) {
        if (kind === 'project' && user.id === input.currentProjectId) continue;
        const key = `${kind}:${user.id}`;
        const known = found.get(key) ?? {
          kind,
          id: user.id,
          name: user.name,
          title: 'title' in user ? user.title : '',
          places: new Set<string>(),
          files: new Set<string>(),
        };
        for (const place of user.places ?? []) known.places.add(place);
        known.files.add(file);
        found.set(key, known);
      }
    }
  }
  // Sorted, so that the same facts read in another order say the same thing (the confirmation
  // compares what it showed with what is true now).
  const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  const sorted = [...found.values()].sort(
    (a, b) =>
      Number(a.kind !== 'project') - Number(b.kind !== 'project') ||
      byText(a.name, b.name) ||
      byText(a.id, b.id),
  );
  return sorted.map((user) => {
    const places = [...user.places].sort(byText);
    const shown =
      places.slice(0, MAX_PLACES).join(', ') + (places.length > MAX_PLACES ? ', …' : '');
    return {
      kind: user.kind,
      id: user.id,
      name: user.name,
      detail: [
        user.kind === 'project' ? 'project' : 'layout preset',
        user.title === '' ? null : user.title,
        shown === '' ? null : shown,
        // Which files, only when there is a choice of them.
        input.files.length > 1 ? [...user.files].sort(byText).join(', ') : null,
      ]
        .filter((part) => part !== null)
        .join(' · '),
    };
  });
}

/** What happens to `count` copies of the library, `bytes` in all. */
export function trashFate(count: number, bytes: number): string {
  const size = formatBytes(bytes);
  return count === 1
    ? `The file (${size}) goes to the system’s trash, not deleted for good.`
    : `The ${count} files (${size}) go to the system’s trash, not deleted for good.`;
}

/** The names of the copies that use any of the files; without the queue's when one of its exports is in none. */
function copiesOf(usage: readonly AssetUsage[]): KeptCopies {
  const union = (kind: keyof KeptCopies): string[] => [
    ...new Set(usage.flatMap((entry) => entry.keptIn?.[kind] ?? [])),
  ];
  const allNamed = usage.every(
    (entry) => entry.keptJobs === undefined || entry.keptIn?.exports !== undefined,
  );
  return {
    exports: allNamed ? union('exports') : [],
    projects: union('projects'),
    layoutPresets: union('layoutPresets'),
    settings: union('settings'),
  };
}

function keptText(usage: readonly AssetUsage[], them: 'it' | 'them'): string | null {
  const copies = copiesOf(usage);
  const sentences = otherCopies(copies, them).map((use) => use.sentence);
  if (usage.some((entry) => entry.keptJobs !== undefined)) {
    const named = exportCopiesText(copies);
    const where = named === null ? '' : ` (${named})`;
    sentences.unshift(
      `Exports that this version cannot read were kept${where}, and they use ${them}; one that a later version makes ends with a warning.`,
    );
  }
  return sentences.length === 0 ? null : sentences.join(' ');
}

/** The sentences of the confirmation of `input`. */
export function describeRemoval(input: RemovalInput): RemovalFacts {
  const { act, files, currentProjectId } = input;
  const many = files.length > 1;
  const users = usersOf(input);
  const projects = users.filter((user) => user.kind === 'project').length;
  const queuedJobs = input.usage.reduce((sum, entry) => sum + entry.queuedJobs, 0);
  const unreadable = input.usage.reduce((most, entry) => Math.max(most, entry.unreadable), 0);
  const [only] = files;
  const held = files.filter(
    (file) =>
      input.held.has(file.sha256) &&
      !input.usage.some(
        (entry) =>
          entry.sha256 === file.sha256 && entry.projects.length + entry.layoutPresets.length > 0,
      ),
  );
  const fate: string[] = [];
  if (act === 'delete') {
    fate.push(
      trashFate(
        files.length,
        files.reduce((sum, file) => sum + file.onDisk, 0),
      ),
    );
  } else {
    fate.push(
      many ? 'The original files stay where they are.' : 'The original file stays where it is.',
    );
    const copies = files.filter((file) => file.copied);
    if (copies.length > 0) {
      const bytes = formatBytes(copies.reduce((sum, file) => sum + file.onDisk, 0));
      fate.push(
        copies.length === 1
          ? `The copy in the library (${bytes}) goes to the system’s trash.`
          : `The ${copies.length} copies in the library (${bytes}) go to the system’s trash.`,
      );
    }
  }
  const them = wordFor(files.length, 'it', 'them');
  const title =
    act === 'delete'
      ? many
        ? `Delete ${files.length} files from the library?`
        : `Delete “${only?.name ?? ''}” from the library?`
      : many
        ? `Remove ${files.length} links?`
        : `Remove the link to “${only?.name ?? ''}”?`;
  return {
    title,
    confirmLabel: act === 'delete' ? 'Move to trash' : 'Remove link',
    usersLead:
      users.length === 0
        ? null
        : `${currentProjectId === null ? 'Used by' : 'Also used by'} ${usersText(projects, users.length - projects, currentProjectId !== null)}:`,
    users,
    affects:
      users.length === 0
        ? null
        : usersText(projects, users.length - projects, currentProjectId !== null),
    offline:
      users.length === 0
        ? null
        : `Where ${wordFor(files.length, 'it is', 'they are')} used shows Media offline; replace ${them} from the panel of a clip.`,
    unlisted:
      unreadable === 0
        ? null
        : `${plural(unreadable, 'file')} that could not be read, or the settings, also ${unreadable === 1 ? 'names' : 'name'} ${them}; not listed above.`,
    unsure: input.usage.find((entry) => entry.note !== undefined)?.note ?? null,
    queued:
      queuedJobs === 0
        ? null
        : `${plural(queuedJobs, 'job')} in the export queue ${wordFor(queuedJobs, 'uses', 'use')} ${them}; ${wordFor(queuedJobs, 'it ends', 'they end')} with a warning.`,
    kept: keptText(input.usage, them),
    held:
      held.length === 0
        ? null
        : `${held.map((file) => file.name).join(', ')} ${wordFor(held.length, 'is', 'are')} still held by what is open in the studio, such as its undo history; removing ${wordFor(held.length, 'it', 'them')} shows Media offline there.`,
    fate,
  };
}
