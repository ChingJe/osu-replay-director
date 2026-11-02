/**
 * The warning before an export that reads files the library does not have: each missing file with
 * the clips that use it, "Replace file…" for each (the file is chosen and put into the project,
 * then the list is made again), "Export anyway" (the video draws a "Media offline" card where the
 * file would show and its sound is silent) and Cancel.
 */

import type { ExportJob, OfflineMedia } from '@ord/core';
import { el } from '../dom.ts';
import { openDialog } from '../ui/dialog.ts';
import { formatLength, formatTenths } from '../studio/timeline/labels.ts';

/** What the warning needs of the studio's project. */
export interface OfflineHost {
  /** The files `job` reads that the library lacks. */
  missing(job: ExportJob): OfflineMedia;
  /**
   * Has the user choose a file for the missing file `sha256`, puts it into the project in its
   * place and returns the job made from the project now; null when nothing was replaced.
   */
  replace(sha256: string): Promise<ExportJob | null>;
}

/** The list of the missing files and their uses. */
function fileList(media: OfflineMedia, replace: (sha256: string) => void): HTMLElement {
  return el(
    'ul',
    { class: 'offline-list', attrs: { 'data-offline-list': '' } },
    media.files.map((file) => {
      const button = el('button', {
        class: 'btn btn--sm',
        text: 'Replace file…',
        attrs: { type: 'button', 'data-offline-replace': file.asset.sha256 },
      });
      button.addEventListener('click', () => replace(file.asset.sha256));
      return el('li', { attrs: { 'data-offline-file': file.asset.name } }, [
        el('div', { class: 'offline-list__head' }, [el('b', { text: file.asset.name }), button]),
        el(
          'ul',
          {},
          file.uses.map((use) =>
            el('li', {
              text: `${use.clip} on ${use.track}, ${formatTenths(use.start)} – ${formatTenths(use.end)} (${formatLength(use.end - use.start)})`,
            }),
          ),
        ),
      ]);
    }),
  );
}

/**
 * Asks whether to export `job` although `media` lists files the library lacks. Resolves to what
 * the user decided: `export` (anyway, or because every file was replaced) with the job as it is
 * now, or `cancel`.
 */
export function confirmOffline(
  job: ExportJob,
  media: OfflineMedia,
  host: OfflineHost,
): Promise<{ answer: 'export'; job: ExportJob } | { answer: 'cancel' }> {
  return new Promise((resolve) => {
    let current = job;
    let listed = media;
    let decided = false;
    const decide = (answer: 'export' | 'cancel'): void => {
      decided = true;
      resolve(answer === 'export' ? { answer, job: current } : { answer });
      parts.close();
    };
    const parts = openDialog({
      title: 'Media files are missing',
      name: 'offline',
      size: 'md',
      onClose: () => {
        if (!decided) resolve({ answer: 'cancel' });
      },
    });
    const intro = el('p', {
      class: 'export-note',
      text: 'These files are not in the library any more. The video shows a “Media offline” card where each would show, and their sound is silent.',
    });
    const list = el('div');
    parts.body.append(intro, list);
    const replace = (sha256: string): void => {
      void host.replace(sha256).then((next) => {
        if (next === null) return;
        current = next;
        listed = host.missing(current);
        if (listed.files.length === 0) decide('export');
        else draw();
      });
    };
    function draw(): void {
      list.replaceChildren(fileList(listed, replace));
    }
    draw();
    const cancel = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-offline-action': 'cancel' },
    });
    const anyway = el('button', {
      class: 'btn btn--primary',
      text: 'Export anyway',
      attrs: { type: 'button', 'data-offline-action': 'export' },
    });
    cancel.addEventListener('click', () => decide('cancel'));
    anyway.addEventListener('click', () => decide('export'));
    parts.footer.append(el('span', { class: 'toolbar__spacer' }), cancel, anyway);
  });
}
