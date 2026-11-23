/**
 * The settings' row of the media library (Library, under Disk usage): how many files it lists and
 * what they take, and the button that opens the library window. The window is the same one the
 * studio's Media tab opens, but with no project to add files to.
 */

import { knownAssets, refreshAssets } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { formatBytes } from '../text-format.ts';
import { libraryFiles, libraryTotals } from '../studio/media-library/library-model.ts';
import { openMediaLibrary } from '../studio/media-library/library-window.ts';
import { actionButton } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';

/** Reads the library's files again, for the row's summary. */
export function refreshMediaLibrary(ctx: SettingsContext): void {
  refreshAssets()
    .then((assets) => {
      ctx.data.mediaLibrary = libraryTotals(libraryFiles(assets.values(), [], () => null));
      ctx.refreshRow('media-library');
    })
    .catch((error: unknown) => ctx.report(error));
}

export function mediaLibraryControl(ctx: SettingsContext): HTMLElement {
  const totals = ctx.data.mediaLibrary;
  if (totals === null && knownAssets().size === 0) return el('span', { class: 'spinner' });
  const summary = totals ?? libraryTotals(libraryFiles(knownAssets().values(), [], () => null));
  const open = actionButton('Manage media library…', 'manage-media-library', () => {
    openMediaLibrary({ project: null });
  });
  return el('div', { class: 'setting-stack' }, [
    el('span', {
      class: 'faint',
      text: `${summary.files} ${summary.files === 1 ? 'file' : 'files'} · ${formatBytes(summary.bytes)}`,
      attrs: { 'data-library-summary': String(summary.files) },
    }),
    el('div', { class: 'setting-actions' }, [open]),
  ]);
}
