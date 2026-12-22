/**
 * The question the media library window asks before it removes the files nothing uses (each
 * listed with its size). It resolves to whether the user confirmed. The questions for Delete and
 * Remove link are `library-removal.ts`'s.
 */

import { el } from '../../dom.ts';
import { formatBytes, plural } from '../../text-format.ts';
import type { UnusedAsset } from '../../project/asset-keep.ts';
import { confirmDialog } from '../../ui/confirm-dialog.ts';
import { icon } from '../../ui/icons.ts';
import { unusedSummary } from './model.ts';

/** Asks whether to remove the unused `files`, each listed with its size. */
export function confirmUnused(files: readonly UnusedAsset[]): Promise<boolean> {
  const { copies, links, fate } = unusedSummary(files);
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
    title: `Remove ${plural(copies + links, 'unused file')}?`,
    name: 'library-unused',
    size: 'md',
    body: [
      el('p', {
        text: 'No project, layout preset, thumbnail or queued export uses these. Only these files are removed.',
      }),
      list,
      ...fate.map((text) => el('p', { text, attrs: { 'data-fate': '' } })),
      el('p', { class: 'faint', text: 'Files added in the last minutes are kept.' }),
    ],
    confirmLabel: [icon('trash-2'), copies > 0 ? 'Move to trash' : 'Remove'],
  });
}
