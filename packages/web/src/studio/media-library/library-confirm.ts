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
import { unusedSummary } from './library-model.ts';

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
    title: `Remove ${plural(count, 'unused file')}?`,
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
