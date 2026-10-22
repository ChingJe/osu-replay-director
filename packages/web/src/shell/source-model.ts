/**
 * The sources of the library on the library screen: which sources an item is
 * in, filtering by them, their counts, and the texts about reading the
 * local osu! installations. Pure.
 */

import { parseLibraryId } from '@ord/core';
import type {
  BeatmapSetInfo,
  IpcEvents,
  LibrarySource,
  LocalSource,
  LocalSourceProblem,
  LocalSourceStatus,
  ReplayInfo,
} from '@ord/core';

/** The sources the library screen filters by, in the order of their chips. */
export const FILTER_SOURCES = ['stable', 'lazer', 'imported'] as const;
export type FilterSource = (typeof FILTER_SOURCES)[number];

export const SOURCE_LABELS: Readonly<Record<FilterSource, string>> = {
  stable: 'stable',
  lazer: 'lazer',
  imported: 'Imported',
};

/** True for the sources whose items are read from an osu! folder and never changed. */
export function isReadOnlySource(source: LibrarySource): boolean {
  return source === 'stable' || source === 'lazer';
}

/** The source an item is listed under, then the other sources it is also in, without repeats. */
export function itemSources(item: Pick<BeatmapSetInfo, 'id' | 'alsoIn'>): LibrarySource[] {
  const sources: LibrarySource[] = [];
  for (const id of [item.id, ...(item.alsoIn ?? [])]) {
    const source = parseLibraryId(id)?.source;
    if (source !== undefined && !sources.includes(source)) sources.push(source);
  }
  return sources;
}

/** The sets in any of `selected` (all of them when none is selected). */
export function filterBySource<T extends Pick<BeatmapSetInfo, 'id' | 'alsoIn'>>(
  items: readonly T[],
  selected: ReadonlySet<FilterSource>,
): T[] {
  if (selected.size === 0) return [...items];
  return items.filter((item) =>
    itemSources(item).some((source) => selected.has(source as FilterSource)),
  );
}

/** How many of `items` each source has (an item in several sources counts in each). */
export function sourceCounts(
  items: readonly Pick<BeatmapSetInfo, 'id' | 'alsoIn'>[],
): Record<FilterSource, number> {
  const counts: Record<FilterSource, number> = { stable: 0, lazer: 0, imported: 0 };
  for (const item of items) {
    for (const source of itemSources(item)) {
      if (source in counts) counts[source as FilterSource]++;
    }
  }
  return counts;
}

/** `1,234`. */
function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

type ScanProgressEvent = IpcEvents['library.scanProgress'];

/** What the scan line says while a source is read, e.g. `Reading lazer database… 1,234/5,678`. */
export function scanText(progress: ScanProgressEvent | null, source: string): string {
  if (progress === null) return `Reading osu! ${source}…`;
  const count =
    progress.total > 1 ? ` ${formatCount(progress.done)}/${formatCount(progress.total)}` : '';
  switch (progress.phase) {
    case 'detect':
      return `Looking for osu! ${progress.source}…`;
    case 'osuDb':
      return 'Reading osu!.db…';
    case 'songs':
      return `Scanning stable beatmap folders…${count}`;
    case 'skins':
      return `Reading ${progress.source} skins…${count}`;
    case 'replays':
      return `Reading ${progress.source} replays…${count}`;
    case 'lazerCopy':
      return 'Copying lazer database…';
    case 'lazerRead':
      return `Reading lazer database…${count}`;
    case 'backgrounds':
      return `Reading stable backgrounds…${count}`;
  }
}

/** The fraction of the current step done, for the scan line (0 when unknown). */
export function scanFraction(progress: ScanProgressEvent | null): number {
  if (progress === null || progress.total <= 0) return 0;
  return Math.min(1, Math.max(0, progress.done / progress.total));
}

const PROBLEM_TEXTS: Readonly<Record<LocalSourceProblem, string>> = {
  busy: 'Files are in use by osu!; showing the last scan. It is tried again shortly.',
  helperMissing: 'The helper that reads the lazer database is missing or does not start.',
  schemaUnsupported: 'This lazer database is newer than this app can read. Update the app.',
  formatUnsupported: 'osu!.db could not be read.',
  songsMissing: 'The Songs folder was not found. Choose it below.',
  overlapsCache: 'This folder overlaps the app’s cache folder, so it is not read. Choose another.',
  unreadable: 'The folder could not be read (see the log for details).',
};

/** What to tell the user about an installation's state, in the folders dialog. */
export function statusText(status: LocalSourceStatus): { text: string; ok: boolean } {
  if (status.problem !== undefined) return { text: PROBLEM_TEXTS[status.problem], ok: false };
  switch (status.state) {
    case 'off':
      return { text: 'Off: not read', ok: false };
    case 'notFound':
      return {
        text: status.mode === 'manual' ? 'Not found in this folder' : 'Not found',
        ok: false,
      };
    case 'scanning':
      return { text: 'Reading…', ok: true };
    case 'error':
      return { text: 'Could not be read', ok: false };
    default:
      return { text: status.mode === 'manual' ? 'Chosen folder' : 'Detected', ok: true };
  }
}

/** A warning worth a notice when an installation's problem appears; null for none. */
function problemNotice(status: LocalSourceStatus): string | null {
  if (status.problem === undefined) return null;
  return `osu! ${status.source}: ${PROBLEM_TEXTS[status.problem]}`;
}

/**
 * The notices for the problems that appeared since `noticed` (the problem
 * last noticed per installation, updated): one when a problem appears, not
 * again while it lasts. `noticed` outlives the screen that shows the notices,
 * so that showing it again does not repeat them.
 */
export function newProblemNotices(
  statuses: readonly LocalSourceStatus[],
  noticed: Map<LocalSource, LocalSourceProblem | undefined>,
): string[] {
  const notices: string[] = [];
  for (const status of statuses) {
    const notice = problemNotice(status);
    if (notice !== null && noticed.get(status.source) !== status.problem) notices.push(notice);
    noticed.set(status.source, status.problem);
  }
  return notices;
}

/**
 * The notice when a rescan ends: `Scan finished: stable 8 sets, lazer 6 sets,
 * nothing new`, counting the sets of the sources that are read, and how many
 * sets were added (or removed) since `before`.
 */
export function scanSummary(
  before: readonly LocalSourceStatus[],
  after: readonly LocalSourceStatus[],
): string {
  const parts: string[] = [];
  let added = 0;
  for (const status of after) {
    if (status.path === null) continue;
    const count = status.counts.beatmapSets;
    parts.push(`${status.source} ${formatCount(count)} set${count === 1 ? '' : 's'}`);
    const old = before.find((entry) => entry.source === status.source);
    added += count - (old?.counts.beatmapSets ?? 0);
  }
  if (parts.length === 0) return 'Scan finished: no osu! folder was found';
  const change =
    added > 0
      ? `${formatCount(added)} new set${added === 1 ? '' : 's'}`
      : added < 0
        ? `${formatCount(-added)} set${added === -1 ? '' : 's'} removed`
        : 'nothing new';
  return `Scan finished: ${parts.join(', ')}, ${change}`;
}

/** True when the library should greet the user instead: no osu! found and nothing imported. */
export function showsOnboarding(
  statuses: readonly LocalSourceStatus[] | null,
  sets: readonly BeatmapSetInfo[],
  replays: readonly ReplayInfo[],
): boolean {
  if (statuses === null || statuses.length === 0) return false;
  const noOsu = statuses.every((status) => status.state === 'notFound' || status.state === 'off');
  return noOsu && sets.length === 0 && replays.length === 0;
}
