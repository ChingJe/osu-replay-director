/**
 * What the cells of the media library window say, as plain text: the length, the size, how a long
 * name is cut, and who or what keeps a file. Kept apart from the window so that each can be tested
 * without a page.
 */

import { formatBytes, plural } from '../../text-format.ts';
import { formatLength } from '../../ui/time-format.ts';
import { usedByText, usedByTip } from './model.ts';
import type { LibraryFile, LibraryKeep } from './model.ts';

/** How long a file plays: `46:12`, `3.5 s`; a dash for a picture. */
export function lengthText(file: LibraryFile): string {
  return file.lengthMs === null ? '—' : formatLength(file.lengthMs);
}

/** The size cell: the file's own size, and whether the library holds those bytes. */
export function sizeCell(file: LibraryFile): { text: string; tip: string | null } {
  const text = formatBytes(file.bytes);
  // A linked file's bytes are the original's, which the library does not hold.
  if (file.storage === 'linked' && !file.copied)
    return { text, tip: 'Linked · not in the library' };
  return { text, tip: null };
}

/** How many characters of a name's end stay visible when the name is cut. */
const NAME_TAIL = 14;

/**
 * A name in two parts: the head, which the cell cuts with an ellipsis when it is too wide, and
 * the tail, which always shows (the end of a name tells copies apart: `take (2).mp4` and
 * `take (3).mp4`). A short name has no tail.
 */
export function splitName(name: string): { head: string; tail: string } {
  if (name.length <= NAME_TAIL * 2) return { head: name, tail: '' };
  return { head: name.slice(0, -NAME_TAIL), tail: name.slice(-NAME_TAIL) };
}

/** The Used by cell: what it says, whether it is faint, and the tip. */
export interface UsedByCell {
  readonly text: string;
  readonly muted: boolean;
  readonly tip: string | null;
}

/** `7` minutes left, at least 1 while any time is left. */
function minutesLeft(untilMs: number, now: number): number {
  return Math.max(1, Math.ceil((untilMs - now) / 60_000));
}

/** `3 min ago`, `just now`. */
function agoText(sinceMs: number, now: number): string {
  const minutes = Math.floor((now - sinceMs) / 60_000);
  return minutes < 1 ? 'just now' : `${minutes} min ago`;
}

function namesText(names: readonly string[]): string {
  return [names.slice(0, -1).join(', '), ...names.slice(-1)].filter(Boolean).join(' and ');
}

/** What a file is kept by: which copies, where they are, and how to let it go. */
function keptCell(keep: Extract<LibraryKeep, { kind: 'kept' }>): UsedByCell {
  const { exports = [], projects = [], settings = [] } = keep.in;
  const uses: { label: string; tip: string }[] = [];
  if (keep.exports) {
    const where =
      exports.length === 0 ? '' : `: ${namesText(exports)} in the app’s settings folder`;
    uses.push({
      label: 'Kept exports',
      tip: `Exports that this version cannot read use it${where}.`,
    });
  }
  if (projects.length > 0) {
    const one = projects.length === 1;
    uses.push({
      label: one ? 'Kept project' : 'Kept projects',
      tip: `${one ? 'A copy kept of a project file uses' : 'Copies kept of project files use'} it: ${namesText(projects)} in the projects folder of the library.`,
    });
  }
  if (settings.length > 0) {
    uses.push({
      label: 'Kept settings',
      tip: `${settings.length === 1 ? 'A copy kept of the settings uses' : 'Copies kept of the settings use'} it: ${namesText(settings)} in the library folder.`,
    });
  }
  const copies = exports.length + projects.length + settings.length;
  const allNamed = !keep.exports || exports.length > 0;
  const release =
    copies === 1
      ? 'Once you move that copy to another folder, it no longer counts as using this file.'
      : 'Once you move those copies to another folder, they no longer count as using this file.';
  return {
    text: uses.length === 1 ? uses[0]!.label : 'Kept copies',
    muted: true,
    tip: [
      ...uses.map((use) => use.tip),
      ...(allNamed ? [release] : []),
      'Remove unused files leaves it.',
    ].join(' '),
  };
}

/**
 * The Used by cell of `file` at `now` (ms since the epoch): the projects and layout presets that
 * use it, or "Unused" when the removal of the unused files would take it, or why it is kept when
 * nothing uses it.
 */
export function usedByCell(file: LibraryFile, now: number): UsedByCell {
  const users = usedByText(file);
  if (users !== null) return { text: users, muted: false, tip: usedByTip(file) };
  const keep = file.keep;
  if (keep === null) return { text: '—', muted: true, tip: null };
  switch (keep.kind) {
    case 'unused':
      return { text: 'Unused', muted: true, tip: null };
    case 'recent': {
      const minutes = Math.round((keep.untilMs - keep.sinceMs) / 60_000);
      return {
        text: `Kept ${minutesLeft(keep.untilMs, now)} more min`,
        muted: true,
        tip: `Added or used ${agoText(keep.sinceMs, now)}. A file added or used in the last ${plural(minutes, 'minute')} is kept even when nothing uses it, and Remove unused files leaves it.`,
      };
    }
    case 'open':
      return {
        text: 'Open project’s history',
        muted: true,
        tip: 'Only the undo history of a project open in the studio names it. Remove unused files leaves it.',
      };
    case 'queued':
      return {
        text: 'Export queue',
        muted: true,
        tip: `${plural(file.queuedJobs, 'job')} in the export queue ${file.queuedJobs === 1 ? 'uses' : 'use'} it. Remove unused files leaves it.`,
      };
    case 'kept':
      return keptCell(keep);
    case 'unsure':
      return {
        text: 'May be in use',
        muted: true,
        tip: `${keep.note} Remove unused files leaves it.`,
      };
    case 'used':
      return {
        text: 'In use',
        muted: true,
        tip: 'Something else names it: the thumbnail, the settings or the copy of a link. Remove unused files leaves it.',
      };
  }
}
