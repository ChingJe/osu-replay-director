/**
 * The rows that take the user's setup to another computer: the settings file (the portable
 * settings, exported and imported) and using a library folder that already exists.
 */

import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import { flushPrefs, importPortableSettings, portableSettings } from '../prefs/prefs-store.ts';
import { openUseLibraryDialog } from '../shell/library-use-dialog.ts';
import { icon } from '../ui/icons.ts';
import { showToast } from '../ui/toast.ts';
import { actionButton } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';

/** Export… and Import… of the settings file. */
export function settingsFileControl(ctx: SettingsContext): HTMLElement {
  const exportFile = actionButton([icon('upload'), 'Export…'], 'export-settings', () => {
    void (async () => {
      await flushPrefs();
      const name = await call('settings.exportFile', { settings: portableSettings() });
      if (name !== null) showToast(`Exported ${name}.`, 'success');
    })().catch((error: unknown) => ctx.report(error));
  });
  const importFile = actionButton([icon('download'), 'Import…'], 'import-settings', () => {
    void (async () => {
      const imported = await call('settings.importFile', {});
      if (imported === null) return;
      ctx.update(importPortableSettings(imported));
      showToast('Imported the settings. Those of this computer are unchanged.', 'success');
    })().catch((error: unknown) => ctx.report(error));
  });
  return el('div', { class: 'setting-actions' }, [exportFile, importFile]);
}

/** The button that points the app at a library folder made before. */
export function libraryUseControl(ctx: SettingsContext): HTMLElement {
  const { location, moveProblem } = ctx.data;
  const choose = actionButton(
    [icon('folder-open'), 'Use an existing folder…'],
    'use-library-folder',
    () => openUseLibraryDialog(),
  );
  // As for moving: nothing can change before the location is known, when it is fixed, or until
  // a restart after a move that left the library unusable.
  choose.disabled = location === null || location.fixed || moveProblem?.code === 'RESTART_REQUIRED';
  return el('div', { class: 'setting-actions' }, [choose]);
}
