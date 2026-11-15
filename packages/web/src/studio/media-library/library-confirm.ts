/**
 * The questions the media library window asks before it takes something away: deleting files
 * from the library or removing links (each says which projects and layout presets use the files,
 * and where), and removing the files nothing uses (each listed with its size). Each resolves to
 * whether the user confirmed.
 */

import type { AssetUsage } from '@ord/core';
import { el } from '../../dom.ts';
import { countOf, formatBytes } from '../../messages.ts';
import type { UnusedAsset } from '../../project/asset-keep.ts';
import { confirmDialog } from '../../ui/confirm-dialog.ts';
import { icon } from '../../ui/icons.ts';
import { affectedUsers, unusedSummary } from './library-model.ts';
import type { LibraryFile } from './library-model.ts';

/** Most places told for one user of a file before "and more". */
const MAX_PLACES = 3;

/** The users of `files`, with where each uses them (`usage` carries the places). */
function usersList(files: readonly LibraryFile[], usage: readonly AssetUsage[]): HTMLElement {
  const places = new Map<string, string[]>();
  for (const entry of usage) {
    for (const [kind, users] of [
      ['project', entry.projects],
      ['layoutPreset', entry.layoutPresets],
    ] as const) {
      for (const user of users) {
        const key = `${kind}:${user.id}`;
        places.set(key, [...(places.get(key) ?? []), ...(user.places ?? [])]);
      }
    }
  }
  const list = el('ul', { class: 'library-users', attrs: { 'data-users': '' } });
  for (const user of affectedUsers(files)) {
    const where = [...new Set(places.get(`${user.kind}:${user.id}`) ?? [])];
    const shown = where.slice(0, MAX_PLACES);
    const detail = [
      ...(shown.length === 0
        ? []
        : [shown.join(', ') + (where.length > shown.length ? ', …' : '')]),
      user.files.join(', '),
    ].join(' · ');
    list.append(
      el('li', { attrs: { 'data-user': user.name } }, [
        el('b', { text: user.name }),
        el('span', {
          text: `${user.kind === 'project' ? 'project' : 'layout preset'} · ${detail}`,
        }),
      ]),
    );
  }
  return list;
}

/**
 * Asks whether to delete `files` from the library (`act` is `delete`) or to remove their links
 * (`unlink`); `usage` tells who uses them. Resolves to whether the user confirmed.
 */
export function confirmRemoval(
  act: 'delete' | 'unlink',
  {
    files,
    usage,
    held,
  }: {
    files: readonly LibraryFile[];
    usage: readonly AssetUsage[];
    /** The files no saved project or layout preset names, only what the page holds open. */
    held: readonly LibraryFile[];
  },
): Promise<boolean> {
  const users = affectedUsers(files);
  const queued = usage.reduce((sum, entry) => sum + entry.queuedJobs, 0);
  const body: (Node | string)[] = [];
  if (users.length > 0) {
    const projects = users.filter((user) => user.kind === 'project').length;
    const presets = users.length - projects;
    body.push(
      el('p', {
        text: `Used by ${[
          projects > 0 ? countOf(projects, 'project') : null,
          presets > 0 ? countOf(presets, 'layout preset') : null,
        ]
          .filter((part) => part !== null)
          .join(' and ')}:`,
      }),
      usersList(files, usage),
      el('p', {
        class: 'library-warn',
        attrs: { 'data-warning': '' },
        text: 'Where the files are used shows Media offline.',
      }),
    );
  }
  if (held.length > 0) {
    body.push(
      el('p', {
        class: 'library-warn',
        attrs: { 'data-held': '' },
        text: `${countOf(held.length, 'file')} (${held.map((file) => file.name).join(', ')}) ${held.length === 1 ? 'is' : 'are'} still held by what is open in the studio, such as its undo history. Removing ${held.length === 1 ? 'it' : 'them'} shows Media offline there.`,
      }),
    );
  }
  if (queued > 0) {
    body.push(
      el('p', {
        class: 'faint',
        text: `${countOf(queued, 'job')} in the export queue use${queued === 1 ? 's' : ''} them; those jobs end with a warning.`,
      }),
    );
  }
  body.push(
    act === 'delete'
      ? el('p', {
          text: `${formatBytes(files.reduce((sum, file) => sum + file.onDisk, 0))} goes to the system’s trash, not deleted for good.`,
        })
      : el('p', { text: 'The original files stay where they are.' }),
  );
  const copied = act === 'unlink' ? files.filter((file) => file.copied) : [];
  if (copied.length > 0) {
    body.push(
      el('p', {
        attrs: { 'data-copies': '' },
        text: `${copied.length === 1 ? 'The copy' : `${copied.length} copies`} in the library (${formatBytes(copied.reduce((sum, file) => sum + file.onDisk, 0))}) go${copied.length === 1 ? 'es' : ''} to the system’s trash.`,
      }),
    );
  }
  const n = files.length;
  return confirmDialog({
    title:
      act === 'delete'
        ? `Delete ${countOf(n, 'file')} from the library?`
        : `Remove ${countOf(n, 'link')}?`,
    name: 'library-remove',
    size: 'md',
    body,
    confirmLabel: act === 'delete' ? [icon('trash-2'), 'Delete'] : 'Remove',
  });
}

/** Asks whether to remove the unused `files`, each listed with what it frees. */
export function confirmUnused(files: readonly UnusedAsset[]): Promise<boolean> {
  const { count, freed, links } = unusedSummary(files);
  const list = el(
    'ul',
    { class: 'library-users', attrs: { 'data-unused-list': '' } },
    files.map((file) =>
      el('li', { attrs: { 'data-unused': file.sha256 } }, [
        el('b', { text: file.name }),
        el('span', { text: file.linked ? 'link only' : formatBytes(file.bytes) }),
      ]),
    ),
  );
  return confirmDialog({
    title: `Remove ${countOf(count, 'unused file')}?`,
    name: 'library-unused',
    size: 'md',
    body: [
      el('p', {
        text: 'No project, layout preset, thumbnail or queued export uses these. Only these files are removed.',
      }),
      list,
      el('p', {
        text: `${formatBytes(freed)} will be freed${links === 0 ? '' : `; ${links === 1 ? 'one link is' : `${links} links are`} forgotten, the originals stay`}. They cannot be restored.`,
      }),
      el('p', { class: 'faint', text: 'Files added in the last minutes are kept.' }),
    ],
    confirmLabel: [icon('trash-2'), 'Remove'],
  });
}
