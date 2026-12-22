/**
 * Installing and removing style packs from the inspector: the "+" next to Style opens a
 * `.ordstyle` file (the main process's open dialog), checks it, shows what it holds (id, version,
 * author, licence, the fonts' licences, what it needs) and installs it on a confirmation; a file
 * that is not a usable pack shows every problem with its place in `style.json` and installs
 * nothing. The page keeps the list of installed packs (`installed-packs.ts`) up to date.
 */

import { ELEMENT_TYPE_INFO, SCENE_KINDS } from '@ord/core';
import type {
  InstalledStylePack,
  StoredLayoutPreset,
  StylePackInstallPreview,
  ThumbnailDesign,
} from '@ord/core';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import { refreshStylePacks } from '../../project/pack-list.ts';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { sceneName } from '../timeline/labels.ts';
import { confirmDialog } from '../../ui/confirm-dialog.ts';
import { openDialog } from '../../ui/dialog.ts';
import { showToast } from '../../ui/toast.ts';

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
    ...row(
      (SCENE_KINDS as readonly string[]).includes(manifest.type)
        ? 'Card'
        : manifest.type === 'thumbnail'
          ? 'Thumbnail'
          : 'Element',
      manifest.type,
    ),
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
 * Checks the file `token` names and, when the user confirms, installs it. `onInstalled` gets
 * the installed pack (the inspector uses it for the element it was opened from).
 */
export async function installFromToken(
  token: string,
  onInstalled: (pack: InstalledStylePack) => void | Promise<void>,
): Promise<void> {
  try {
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
          // The pack is installed whether or not the page can read the list again just now.
          await refreshStylePacks().catch((error: unknown) => console.error(error));
          dialog.close();
          // The newest toast is the one that stays: a pack that is not for the place it was
          // imported from says so after the install.
          showToast(`Installed ${pack.manifest.id} ${pack.manifest.version}`);
          await onInstalled(pack);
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

/**
 * Opens the file dialog, checks the file and, when the user confirms, installs it (see
 * {@link installFromToken}).
 */
export async function importStylePack(
  onInstalled: (pack: InstalledStylePack) => void | Promise<void>,
): Promise<void> {
  try {
    const token = await call('stylePacks.pickFile', {});
    if (token !== null) await installFromToken(token, onInstalled);
  } catch (error) {
    showToast(describeError(error), 'error');
  }
}

/** What would fall back to a default if the pack `id` were removed: what is drawn in it and layout presets. */
export interface PackUse {
  /** The names of the project's clips, cards and thumbnail in the pack's style. */
  elements: string[];
  /** The names of the saved layout presets that carry the pack. */
  layoutPresets: string[];
}

/**
 * What the project draws in styles: the element and card clips of its time line, and its
 * thumbnail. (The look kept for new cards is not drawn anywhere, so it is not counted: a card
 * made from it later falls back to the default.)
 */
export interface StyledProject {
  readonly timeline: Pick<EditTimeline, 'video'>;
  readonly thumbnail: Pick<ThumbnailDesign, 'styleId'>;
}

/** Where the pack `id` is used: by `project`'s clips and cards and by the saved layout presets `presets`. */
export function packUse(
  id: string,
  project: StyledProject,
  presets: readonly Pick<StoredLayoutPreset, 'layoutPreset'>[],
): PackUse {
  return {
    elements: [
      ...elementClipsOf(project.timeline)
        .filter((clip) => clip.styleId === id)
        .map((clip) => clip.name ?? ELEMENT_TYPE_INFO[clip.type].name),
      ...cardClipsOf(project.timeline)
        .filter((clip) => clip.styleId === id)
        .map((clip) => clip.name ?? sceneName(clip.scene)),
      ...(project.thumbnail.styleId === id ? ['Thumbnail'] : []),
    ],
    layoutPresets: presets
      .filter((entry) => entry.layoutPreset.stylePacks.some((pack) => pack.id === id))
      .map((entry) => entry.layoutPreset.manifest.name),
  };
}

/** What the removal dialog says about `use`; null when nothing uses the pack. */
export function removalWarning(use: PackUse): string | null {
  const parts: string[] = [];
  if (use.elements.length > 0) {
    parts.push(
      `${use.elements.join(', ')} ${use.elements.length === 1 ? 'is' : 'are'} drawn in it and will fall back to the default style`,
    );
  }
  if (use.layoutPresets.length > 0) {
    // Removing a pack only takes its id out of the installed list: the layout presets keep it.
    const one = use.layoutPresets.length === 1;
    parts.push(
      `${use.layoutPresets.join(', ')} ${one ? 'carries' : 'carry'} it and ${one ? 'is' : 'are'} not affected: the pack file stays with ${one ? 'it' : 'them'}`,
    );
  }
  return parts.length === 0 ? null : `${parts.join('; ')}.`;
}

/**
 * Uninstalls the pack `id`: elements and cards that use it are drawn in their type's default
 * style. When the project's elements or cards or saved layout presets use it, the user is asked
 * first.
 */
export async function removeStylePack(id: string, project: StyledProject): Promise<void> {
  try {
    const presets = await call('layoutPresets.list', {}).catch(() => []);
    const warning = removalWarning(packUse(id, project, presets));
    if (
      warning !== null &&
      !(await confirmDialog({
        title: 'Remove style pack',
        name: 'style-pack-remove',
        body: [el('p', { text: `${warning} Remove ${id} anyway?` })],
        confirmLabel: 'Remove pack',
      }))
    ) {
      return;
    }
    await call('stylePacks.remove', { id });
    await refreshStylePacks().catch((error: unknown) => console.error(error));
    showToast(`Removed ${id}`);
  } catch (error) {
    showToast(describeError(error), 'error');
  }
}
