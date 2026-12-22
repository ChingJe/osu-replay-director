/**
 * What the media library window shows and decides without touching the page: its rows (a file of
 * the library with who uses it), how they are filtered and sorted, and which of the selected
 * files each action applies to (a mixed selection is not refused: an action takes the files it
 * fits and says how many it left out).
 */

import { SOUND_TYPES, VIDEO_TYPES } from '@ord/core';
import type { AssetInfo, AssetUsage, MediaStatus } from '@ord/core';
import type { KeepJudgement } from '../../project/asset-keep.ts';
import { plural } from '../../text-format.ts';
import { trashFate } from '../media/removal-model.ts';

export type LibraryKind = 'video' | 'picture' | 'sound';
/** How the library holds a file: only pointed to, a private copy, or a copy made by converting. */
export type LibraryStorage = 'linked' | 'copied' | 'converted';

/** A project or layout preset that uses a file. */
export interface LibraryUser {
  readonly id: string;
  readonly name: string;
}

/**
 * Why a file no saved project or layout preset names is listed as it is: the removal of the
 * unused files would take it (`unused`), or it stays (`recent`: added or used a moment ago, until
 * `untilMs`; `open`: only what is open in the studio names it; `queued`: the export queue;
 * `kept`: exports a newer version left;
 * `used`: something else names it; `unsure`: that cannot be told, as `note` says).
 */
export type LibraryKeep =
  | { readonly kind: 'unused' }
  | { readonly kind: 'recent'; readonly sinceMs: number; readonly untilMs: number }
  | { readonly kind: 'open' }
  | { readonly kind: 'queued' }
  | { readonly kind: 'kept' }
  | { readonly kind: 'used' }
  | { readonly kind: 'unsure'; readonly note: string };

/** One file of the library as the window lists it. */
export interface LibraryFile {
  /** The SHA-256 of a copy, or the `link-…` key of a linked file. */
  readonly key: string;
  readonly name: string;
  readonly kind: LibraryKind;
  readonly storage: LibraryStorage;
  /** How long it plays, ms; null for a picture. */
  readonly lengthMs: number | null;
  /** What the library holds on disk: nothing for a linked file with no copy. */
  readonly onDisk: number;
  /** The size of the file itself (what a linked file's original weighs). */
  readonly bytes: number;
  /** A linked file the library also holds a copy of. */
  readonly copied: boolean;
  /** The original of a linked file is not where it was. */
  readonly offline: boolean;
  /** Where the original is, for a linked file; null when not told. */
  readonly path: string | null;
  /** What a converted file was made from. */
  readonly convertedFrom: string | null;
  readonly lastUsedMs: number;
  readonly projects: readonly LibraryUser[];
  readonly layoutPresets: readonly LibraryUser[];
  /** How many unfinished export jobs name it. */
  readonly queuedJobs: number;
  /** How many exports that a newer version left name it. */
  readonly keptJobs: number;
  /**
   * What nothing saved naming it means for it; null when it has users, or when the judgement is
   * not known (reading it failed, or the file is newer than it).
   */
  readonly keep: LibraryKeep | null;
}

/** The kind of file a library file type is. */
function kindOf(type: AssetInfo['type']): LibraryKind {
  if ((SOUND_TYPES as readonly string[]).includes(type)) return 'sound';
  return (VIDEO_TYPES as readonly string[]).includes(type) ? 'video' : 'picture';
}

/**
 * The rows of the window: every file of `assets`, with how the library holds it (`status` says
 * whether a linked original is there) and who uses it (`usage`, one entry for each file that is
 * named anywhere) and, for a file none of them names, why it is unused or kept (`judgement`, the
 * one rule the removal of the unused files uses too; null when it could not be read).
 */
export function libraryFiles(
  assets: Iterable<AssetInfo>,
  usage: readonly AssetUsage[],
  status: (key: string) => MediaStatus | null,
  judgement: KeepJudgement | null = null,
): LibraryFile[] {
  const users = new Map(usage.map((entry) => [entry.sha256, entry]));
  return [...assets].map((asset) => {
    const linked = asset.linked === true;
    const look = linked ? status(asset.sha256) : null;
    const entry = users.get(asset.sha256);
    const projects = (entry?.projects ?? []).map(({ id, name }) => ({ id, name }));
    const layoutPresets = (entry?.layoutPresets ?? []).map(({ id, name }) => ({ id, name }));
    const jobs = { queuedJobs: entry?.queuedJobs ?? 0, keptJobs: entry?.keptJobs ?? 0 };
    return {
      key: asset.sha256,
      name: asset.name,
      kind: kindOf(asset.type),
      storage: linked ? 'linked' : asset.converted === undefined ? 'copied' : 'converted',
      lengthMs: asset.durationMs,
      onDisk: linked && asset.copied !== true ? 0 : asset.bytes,
      bytes: asset.bytes,
      copied: asset.copied === true,
      offline: look?.state === 'offline',
      path: look?.displayPath ?? null,
      convertedFrom: asset.converted ?? null,
      lastUsedMs: asset.lastUsedMs,
      projects,
      layoutPresets,
      ...jobs,
      keep:
        projects.length + layoutPresets.length > 0 ? null : keepOf(asset.sha256, jobs, judgement),
    };
  });
}

/** Why a file nothing saved names is unused or kept, by the `judgement`; null when it says nothing. */
function keepOf(
  key: string,
  jobs: Pick<LibraryFile, 'queuedJobs' | 'keptJobs'>,
  judgement: KeepJudgement | null,
): LibraryKeep | null {
  if (judgement === null) return null;
  if (judgement.files.some((file) => file.sha256 === key)) return { kind: 'unused' };
  const kept = judgement.kept.get(key);
  if (kept === undefined) return null;
  if (kept.reason === 'recent' && kept.sinceMs !== null && kept.untilMs !== null) {
    return { kind: 'recent', sinceMs: kept.sinceMs, untilMs: kept.untilMs };
  }
  if (judgement.held.has(key)) return { kind: 'open' };
  if (jobs.queuedJobs > 0) return { kind: 'queued' };
  if (jobs.keptJobs > 0) return { kind: 'kept' };
  return kept.note === undefined ? { kind: 'used' } : { kind: 'unsure', note: kept.note };
}

export type LibrarySortKey = 'name' | 'type' | 'size' | 'last';
export type LibraryFilter = 'all' | LibraryKind;

/** Which way a column sorts first: names and kinds from the top, sizes and dates largest first. */
export function firstDirection(key: LibrarySortKey): 1 | -1 {
  return key === 'name' || key === 'type' ? 1 : -1;
}

/** The files that pass the kind filter and the search, in the order `key` and `direction` give. */
export function visibleFiles(
  files: readonly LibraryFile[],
  view: {
    filter: LibraryFilter;
    search: string;
    key: LibrarySortKey;
    direction: 1 | -1;
  },
): LibraryFile[] {
  const needle = view.search.trim().toLowerCase();
  const value = (file: LibraryFile): string | number => {
    switch (view.key) {
      case 'name':
        return file.name.toLowerCase();
      case 'type':
        return file.kind;
      case 'size':
        return file.bytes;
      case 'last':
        return file.lastUsedMs;
    }
  };
  return files
    .filter(
      (file) =>
        (view.filter === 'all' || file.kind === view.filter) &&
        (needle === '' || file.name.toLowerCase().includes(needle)),
    )
    .sort((a, b) => {
      const [x, y] = [value(a), value(b)];
      return (x < y ? -1 : x > y ? 1 : a.name.localeCompare(b.name)) * view.direction;
    });
}

/**
 * What stays selected when the rows shown are `shown`: only the files in them, so that an action
 * never reaches a file the user cannot see (a file manager does the same when the view changes).
 */
export function selectionOfShown(
  selected: ReadonlySet<string>,
  shown: readonly { readonly key: string }[],
): Set<string> {
  const keys = new Set(shown.map((file) => file.key));
  return new Set([...selected].filter((key) => keys.has(key)));
}

/**
 * The keys from `anchor` to `key` among `keys` (the rows shown, in order), both included; just
 * `key` when the anchor is not among them (it was filtered out).
 */
export function rangeBetween(
  keys: readonly string[],
  anchor: string | null,
  key: string,
): string[] {
  const from = anchor === null ? -1 : keys.indexOf(anchor);
  const to = keys.indexOf(key);
  if (from < 0 || to < 0) return [key];
  return keys.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/**
 * The selection after the header's box was clicked: every row shown ticked, or, when they all
 * were, none of them. Files not shown keep whatever they had.
 */
export function afterHeaderBox(
  selected: ReadonlySet<string>,
  shownKeys: readonly string[],
): Set<string> {
  const next = new Set(selected);
  if (shownKeys.every((key) => next.has(key))) for (const key of shownKeys) next.delete(key);
  else for (const key of shownKeys) next.add(key);
  return next;
}

/** How many files and how many bytes of disk the library holds. */
export function libraryTotals(files: readonly LibraryFile[]): { files: number; bytes: number } {
  return { files: files.length, bytes: files.reduce((sum, file) => sum + file.onDisk, 0) };
}

export type LibraryAction = 'add' | 'copy' | 'unlink' | 'delete' | 'show';

/** What the window knows besides the file when it decides whether an action fits it. */
export interface ActionContext {
  /** A project is open to add files to (not when the window was opened from the settings). */
  readonly canAdd: boolean;
  /** Keys of the linked files being copied into the library now. */
  readonly copying: ReadonlySet<string>;
}

interface ActionRule {
  readonly label: string;
  /** Whether the action fits `file`. */
  fits(file: LibraryFile, context: ActionContext): boolean;
  /** Why the action is off when it fits none of the selection. */
  readonly none: string;
}

export const ACTION_RULES: Readonly<Record<LibraryAction, ActionRule>> = {
  add: {
    label: 'Add to project',
    fits: (file, context) => context.canAdd && !file.offline,
    none: 'Offline files cannot be added',
  },
  copy: {
    label: 'Copy into library',
    fits: (file, context) =>
      file.storage === 'linked' && !file.copied && !file.offline && !context.copying.has(file.key),
    none: 'Only for linked files that are not copied yet',
  },
  unlink: {
    label: 'Remove link',
    fits: (file) => file.storage === 'linked',
    none: 'Only for linked files',
  },
  delete: {
    label: 'Delete from library',
    fits: (file) => file.storage !== 'linked',
    none: 'Only for copied or converted files',
  },
  show: {
    label: 'Show in folder',
    fits: (file) => !file.offline,
    none: 'The original is missing',
  },
};

/** The files of `selected` that `action` applies to. */
export function actionTargets(
  action: LibraryAction,
  selected: readonly LibraryFile[],
  context: ActionContext,
): LibraryFile[] {
  return selected.filter((file) => ACTION_RULES[action].fits(file, context));
}

/** The state of an action's button for `selected`: whether it is on, and what its tip says. */
export function actionState(
  action: LibraryAction,
  selected: readonly LibraryFile[],
  context: ActionContext,
): { enabled: boolean; count: number; tip: string } {
  const rule = ACTION_RULES[action];
  const count = actionTargets(action, selected, context).length;
  if (action === 'add' && !context.canAdd) {
    return { enabled: false, count, tip: 'Open a project to add files' };
  }
  if (selected.length === 0) return { enabled: false, count, tip: 'Select one or more files' };
  if (count === 0) return { enabled: false, count, tip: rule.none };
  return {
    enabled: true,
    count,
    tip:
      count < selected.length
        ? `Applies to ${count} of the ${selected.length} selected`
        : `${rule.label} (${count})`,
  };
}

/** What a toast adds when `skipped` of the selected files did not fit the action; empty for none. */
export function skippedNote(skipped: number): string {
  return skipped === 0 ? '' : ` · ${skipped} skipped`;
}

/** Which action the Delete key runs: Remove link when everything selected is linked, else Delete. */
export function deleteKeyAction(selected: readonly LibraryFile[]): LibraryAction {
  return selected.length > 0 && selected.every((file) => file.storage === 'linked')
    ? 'unlink'
    : 'delete';
}

/** "2 projects · 1 layout preset"; null for a file nothing uses. */
export function usedByText(file: LibraryFile): string | null {
  const parts = [
    file.projects.length > 0 ? plural(file.projects.length, 'project') : null,
    file.layoutPresets.length > 0 ? plural(file.layoutPresets.length, 'layout preset') : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join(' · ');
}

/** The names of what uses the file, one per line (the cell's tip). */
export function usedByTip(file: LibraryFile): string {
  return [
    ...file.projects.map((project) => project.name),
    ...file.layoutPresets.map((preset) => `Layout preset: ${preset.name}`),
  ].join('\n');
}

/** What the confirmation of removing the files that nothing uses says of them: `fate` is a sentence each for the copies and the links. */
export function unusedSummary(files: readonly { bytes: number; linked: boolean }[]): {
  copies: number;
  links: number;
  fate: string[];
} {
  const links = files.filter((file) => file.linked).length;
  const copies = files.length - links;
  const fate: string[] = [];
  if (copies > 0)
    fate.push(
      trashFate(
        copies,
        files.reduce((sum, file) => sum + file.bytes, 0),
      ),
    );
  if (links === 1) fate.push('One link is removed; the original file stays where it is.');
  if (links > 1) fate.push(`${links} links are removed; the original files stay where they are.`);
  return { copies, links, fate };
}
