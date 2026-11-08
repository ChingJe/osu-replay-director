/**
 * "Import from library…": every file of the library (pictures, videos, sounds), with how much the
 * projects and layout presets use it, to be put in this project's media list. Nothing is copied
 * (the project names the same file) and nothing is put on the time line.
 */

import { AUDIO_TYPES, VIDEO_TYPES } from '@ord/core';
import type { AssetInfo, AssetUsage } from '@ord/core';
import { hasAsset, knownAssets, mediaLengths, refreshAssets } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import { formatBytes } from '../messages.ts';
import { openDialog } from '../ui/dialog.ts';
import { Segmented } from '../ui/segmented.ts';
import { showToast } from '../ui/toast.ts';
import { MEDIA_FULL, withMedia } from './media-list.ts';
import type { FileChooser } from './options-form.ts';
import type { StudioState } from './studio-state.ts';
import { formatLength } from './timeline/labels.ts';

/** What the dialog needs of the studio. */
export interface ImportHost {
  readonly state: StudioState;
  readonly files: FileChooser;
  /** The id of the project's file; null while it is a draft with none. */
  projectId(): string | null;
}

type Filter = 'all' | 'images' | 'video' | 'audio';

const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'images', label: 'Images' },
  { value: 'video', label: 'Video' },
  { value: 'audio', label: 'Audio' },
];

const isKind = (asset: AssetInfo, kinds: readonly string[]): boolean => kinds.includes(asset.type);

/** Whether `asset` passes the filter of the kind of file. */
function passes(asset: AssetInfo, filter: Filter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'video':
      return isKind(asset, VIDEO_TYPES);
    case 'audio':
      return isKind(asset, AUDIO_TYPES);
    case 'images':
      return !isKind(asset, VIDEO_TYPES) && !isKind(asset, AUDIO_TYPES);
  }
}

const plural = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

/** "Used in 2 projects · 1 layout preset"; "Not used anywhere right now" for none. */
export function usedInText(projects: number, layoutPresets: number): string {
  const parts = [
    projects > 0 ? plural(projects, 'project') : null,
    layoutPresets > 0 ? plural(layoutPresets, 'layout preset') : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? 'Not used anywhere right now' : `Used in ${parts.join(' · ')}`;
}

/** The library's files for the dialog: the ones the library has, a deleted file waiting for the trash not among them. */
function libraryFiles(): AssetInfo[] {
  return [...knownAssets().values()].filter((asset) => hasAsset(asset.sha256));
}

/** One card: a checkbox over the file's thumbnail, its name, kind and size, and where it is used. */
function card(
  host: ImportHost,
  asset: AssetInfo,
  inProject: boolean,
  used: string,
  names: string,
  selected: Set<string>,
  changed: () => void,
): HTMLElement {
  const box = el('input', {
    attrs: { type: 'checkbox', 'data-import-pick': asset.sha256, 'aria-label': asset.name },
  });
  box.checked = inProject || selected.has(asset.sha256);
  box.disabled = inProject;
  box.addEventListener('change', () => {
    if (box.checked) selected.add(asset.sha256);
    else selected.delete(asset.sha256);
    label.dataset.selected = String(box.checked);
    changed();
  });
  const length = mediaLengths().get(asset.sha256);
  const thumb = el('div', { class: 'studio-import__thumb' }, [
    host.files.thumbnail(asset.sha256),
    length === undefined ? null : el('i', { text: formatLength(length) }),
  ]);
  const kind = isKind(asset, AUDIO_TYPES)
    ? 'Sound'
    : isKind(asset, VIDEO_TYPES)
      ? 'Video'
      : 'Picture';
  const label = el(
    'label',
    {
      class: 'studio-import__card',
      attrs: {
        'data-import': asset.sha256,
        'data-in-project': String(inProject),
        'data-selected': String(box.checked),
        ...(names === '' ? {} : { title: names }),
      },
    },
    [
      thumb,
      box,
      el('span', { class: 'studio-import__name', text: asset.name }),
      el('span', { class: 'studio-import__detail', text: `${kind} · ${formatBytes(asset.bytes)}` }),
      inProject
        ? el('b', { class: 'studio-import__badge', text: 'In this project' })
        : el('span', { class: 'studio-import__used', text: used }),
    ],
  );
  return label;
}

/**
 * Shows the dialog and puts the files the user chooses in the project's media list as one step
 * (the project's file is made then, for a draft). Resolves once the dialog is closed; never
 * rejects.
 */
export async function importFromLibrary(host: ImportHost): Promise<void> {
  await refreshAssets();
  let usage: AssetUsage[] = [];
  let usageProblem = false;
  try {
    usage = await call('assets.usage', { sha256: null });
  } catch {
    usageProblem = true;
  }
  const id = host.projectId();
  const usageOf = new Map(usage.map((entry) => [entry.sha256, entry]));
  const inProject = new Set(host.state.project.media.map((asset) => asset.sha256));
  const selected = new Set<string>();
  let filter: Filter = 'all';
  let search = '';
  const dialog = openDialog({ title: 'Import from library', name: 'media-import', size: 'lg' });
  const grid = el('div', { class: 'studio-import__grid', attrs: { 'data-import-grid': '' } });
  const count = el('span', { class: 'studio-media__affects', attrs: { 'data-import-count': '' } });
  const add = el('button', {
    class: 'btn btn--primary',
    attrs: { type: 'button', 'data-action': 'confirm' },
  });
  const draw = (): void => {
    const needle = search.trim().toLowerCase();
    const shown = libraryFiles().filter(
      (asset) => passes(asset, filter) && asset.name.toLowerCase().includes(needle),
    );
    grid.replaceChildren(
      ...(shown.length === 0
        ? [el('p', { class: 'studio-empty', text: 'No file of the library matches.' })]
        : shown.map((asset) => {
            const entry = usageOf.get(asset.sha256);
            const projects = (entry?.projects ?? []).filter((project) => project.id !== id);
            const presets = entry?.layoutPresets ?? [];
            return card(
              host,
              asset,
              inProject.has(asset.sha256),
              usageProblem ? '' : usedInText(projects.length, presets.length),
              [...projects.map((p) => p.name), ...presets.map((p) => p.name)].join('\n'),
              selected,
              update,
            );
          })),
    );
  };
  function update(): void {
    count.textContent = selected.size === 0 ? '' : `${selected.size} selected`;
    add.textContent = selected.size === 0 ? 'Add to project' : `Add ${selected.size} to project`;
    add.disabled = selected.size === 0;
  }
  const segmented = new Segmented<Filter>({
    label: 'Kind of file',
    name: 'import-filter',
    options: FILTERS,
    value: filter,
    onChange: (value) => {
      filter = value;
      draw();
    },
  });
  const searchBox = el('input', {
    class: 'input',
    attrs: {
      type: 'search',
      placeholder: 'Search files',
      'aria-label': 'Search files',
      'data-import-search': '',
    },
  });
  searchBox.addEventListener('input', () => {
    search = searchBox.value;
    draw();
  });
  dialog.body.append(
    el('div', { class: 'studio-import__bar' }, [
      segmented.element,
      searchBox,
      el('span', {
        class: 'faint',
        text: usageProblem
          ? 'Where the files are used could not be read.'
          : 'Every file any project or layout preset has used. Adding one does not copy it.',
      }),
    ]),
    grid,
  );
  const cancel = el('button', {
    class: 'btn',
    text: 'Cancel',
    attrs: { type: 'button', 'data-action': 'cancel' },
  });
  cancel.addEventListener('click', () => dialog.close());
  add.addEventListener('click', () => {
    const base = host.state.committed;
    const chosen = libraryFiles()
      .filter((asset) => selected.has(asset.sha256))
      .map((asset) => ({ sha256: asset.sha256, type: asset.type, name: asset.name }));
    const media = withMedia(base.media, chosen);
    if (media === null) {
      showToast(MEDIA_FULL, 'error');
      return;
    }
    host.state.commit(
      { media },
      chosen.length === 1
        ? `Add ${chosen[0]!.name} to the project`
        : `Add ${chosen.length} files to the project`,
      false,
    );
    dialog.close();
  });
  dialog.footer.append(count, cancel, add);
  update();
  draw();
  searchBox.focus();
}
