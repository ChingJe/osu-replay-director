/**
 * Installing and removing style packs from the inspector: the "+" next to Style opens a
 * `.ordstyle` file (the main process's open dialog), checks it, shows what it holds (id, version,
 * author, licence, the fonts' licences, what it needs) and installs it on a confirmation; a file
 * that is not a usable pack shows every problem with its place in `style.json` and installs
 * nothing. The page keeps the list of installed packs (`installed-packs.ts`) up to date.
 */

import type { InstalledStylePack, StylePackInstallPreview } from '@ord/core';
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { setInstalledPacks } from '../render/hud/installed-packs.ts';
import { openDialog } from '../ui/dialog.ts';
import { showToast } from '../ui/toast.ts';

/** Reads the installed packs from the main process into the page. */
export async function refreshStylePacks(): Promise<void> {
  setInstalledPacks(await call('stylePacks.list', {}));
}

type ShownPreview = Extract<StylePackInstallPreview, { ok: true }>;

function row(label: string, value: string): HTMLElement[] {
  return [el('span', { class: 'faint', text: label }), el('span', { text: value })];
}

function versionText(preview: ShownPreview): string {
  const { version } = preview.manifest;
  const { installed } = preview;
  if (installed === null) return version;
  switch (preview.relation) {
    case 'same':
      return `${version} (already installed)`;
    case 'newer':
      return `${version} (replaces ${installed.version})`;
    case 'older':
      return `${version} (older than the installed ${installed.version})`;
    default:
      return `${version} (replaces another file of version ${installed.version})`;
  }
}

/** What the pack holds, as the install dialog lists it. */
function summary(preview: ShownPreview): HTMLElement {
  const { manifest } = preview;
  const fonts = Object.values(manifest.fonts ?? {});
  const cells = [
    ...row('Element', manifest.type),
    ...row('Id', manifest.id),
    ...row('Version', versionText(preview)),
    ...row('Author', manifest.author),
    ...row('Licence', manifest.license),
    ...row(
      'Contents',
      `${Object.keys(manifest.assets ?? {}).length} images, ${fonts.length} fonts, ${(manifest.params ?? []).length} options`,
    ),
    ...fonts.flatMap((font) => row('Font', `${font.family} (${font.license})`)),
    ...row('Needs', preview.needs.length === 0 ? 'nothing' : preview.needs.join(', ')),
  ];
  return el('div', { class: 'studio-pack-kv', attrs: { 'data-field': 'pack-summary' } }, cells);
}

function buttons(dialogClose: () => void, confirm?: HTMLButtonElement): HTMLElement[] {
  const cancel = el('button', {
    class: 'btn',
    text: confirm === undefined ? 'OK' : 'Cancel',
    attrs: { type: 'button', 'data-action': 'cancel' },
  });
  cancel.addEventListener('click', dialogClose);
  return confirm === undefined ? [cancel] : [cancel, confirm];
}

/** Lists why a file is not installed. */
function showRefusal(preview: Extract<StylePackInstallPreview, { ok: false }>): void {
  const dialog = openDialog({
    title: `${preview.fileName} can't be installed`,
    name: 'style-pack-refused',
    size: 'md',
  });
  const total = preview.errors.length + preview.omitted;
  dialog.body.append(
    el('p', {
      text: `Nothing was installed. ${total} problem${total === 1 ? '' : 's'} in the pack:`,
    }),
    el(
      'ul',
      { class: 'studio-pack-errors', attrs: { 'data-field': 'pack-errors' } },
      preview.errors.map((line) => el('li', { text: line })),
    ),
    ...(preview.omitted > 0
      ? [el('p', { class: 'faint', text: `and ${preview.omitted} more.` })]
      : []),
  );
  dialog.footer.append(...buttons(dialog.close));
}

/**
 * Opens the file dialog, checks the file and, when the user confirms, installs it. `onInstalled`
 * gets the installed pack (the inspector uses it for the element it was opened from).
 */
export async function importStylePack(
  onInstalled: (pack: InstalledStylePack) => void,
): Promise<void> {
  try {
    const token = await call('stylePacks.pickFile', {});
    if (token === null) return;
    const preview = await call('stylePacks.previewInstall', { token });
    if (!preview.ok) {
      showRefusal(preview);
      return;
    }
    const dialog = openDialog({
      title: `Install “${preview.manifest.name}”`,
      name: 'style-pack-install',
      size: 'md',
    });
    const confirm = el('button', {
      class: 'btn btn--primary',
      text: preview.relation === 'same' ? 'Use' : 'Install and use',
      attrs: { type: 'button', 'data-action': 'confirm' },
    });
    confirm.addEventListener('click', () => {
      confirm.disabled = true;
      call('stylePacks.install', {
        token,
        sha256: preview.sha256,
        replace: preview.installed !== null && preview.relation !== 'same',
      })
        .then(async (pack) => {
          await refreshStylePacks();
          dialog.close();
          onInstalled(pack);
          showToast(`Installed ${pack.manifest.id} ${pack.manifest.version}`);
        })
        .catch((error: unknown) => {
          confirm.disabled = false;
          showToast(describeError(error), 'error');
        });
    });
    dialog.body.append(
      ...(preview.manifest.description === undefined
        ? []
        : [el('p', { text: preview.manifest.description })]),
      summary(preview),
    );
    dialog.footer.append(...buttons(dialog.close, confirm));
  } catch (error) {
    showToast(describeError(error), 'error');
  }
}

/** Uninstalls the pack `id`: elements that use it are drawn in their type's default style. */
export async function removeStylePack(id: string): Promise<void> {
  try {
    await call('stylePacks.remove', { id });
    await refreshStylePacks();
    showToast(`Removed ${id}`);
  } catch (error) {
    showToast(describeError(error), 'error');
  }
}
