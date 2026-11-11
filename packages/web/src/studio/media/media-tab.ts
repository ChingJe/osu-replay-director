/**
 * The library's Media tab: the project's media list and the files it uses (the pictures and
 * videos of its elements, the sound files of its sound clips), each with its kind, its length
 * and how much of the project uses it; a file the library lost is red. A row is dragged onto a
 * track of the timeline, added with its Add button, or taken out of the project (its menu,
 * a right-click, or Delete with the row selected). Files are brought in with "Add file…": the
 * open dialog, then the import panel, which says what each file needs before anything is copied,
 * linked or converted; what arrives is put in the project's media list.
 */

import type { AssetInfo, AssetRef } from '@ord/core';
import { assetName, hasAsset, knownAssets, mediaLengths } from '../../assets/asset-catalogue.ts';
import { el } from '../../dom.ts';
import { attachDropdown, openContextMenu } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import type { MediaPrefs } from '../../prefs/media-prefs.ts';
import type { ToastKind } from '../../messages.ts';
import { addFiles } from './import/add-files.ts';
import { MEDIA_FULL, withMedia } from './media-list.ts';
import { isBeingAdded } from '../library-add.ts';
import type { LibraryItem } from '../library-add.ts';
import { deleteFromLibrary } from './media-delete.ts';
import { importFromLibrary } from './media-import.ts';
import type { DeleteHost } from './media-delete.ts';
import { removeFromProject } from './media-remove.ts';
import { mediaKind, mediaRows, mediaUse, useText } from './media-rows.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { formatLength } from '../../ui/time-format.ts';

export interface MediaTabConfig extends Pick<DeleteHost, 'projectId'> {
  readonly state: StudioState;
  readonly files: FileChooser;
  /** How media files are brought in now. */
  prefs(): MediaPrefs;
  /** Keeps changed media prefs (how fast this computer converts). */
  setPrefs(media: MediaPrefs): void;
  /** The settings' ffmpeg row. */
  openSettings(page: 'video'): void;
  toast(message: string, kind?: ToastKind): void;
  /** Puts `item` on the timeline (a button pressed); settles once it is, or why not is said. */
  add(item: LibraryItem): Promise<void>;
  /** Makes `node` draggable onto a track as `item`. */
  draggable(node: HTMLElement, item: LibraryItem): void;
}

export class MediaTab {
  private readonly config: MediaTabConfig;
  /** The file whose row is selected (Delete takes it out of the project); null for none. */
  private selected: string | null = null;
  /** Whether a row had the keyboard when the tab was last drawn: it gets it back when drawn again. */
  private keyboardInRow = false;

  constructor(config: MediaTabConfig) {
    this.config = config;
  }

  /** The button that opens the import panel for the files the user chooses. */
  private addFileButton(): HTMLElement {
    const button = el('button', {
      class: 'btn btn--sm',
      attrs: { type: 'button', 'data-media-add': 'file' },
    });
    button.append(icon('plus', 'sm'), 'Add file…');
    button.addEventListener('click', () => {
      button.disabled = true;
      // `addFiles` tells the user of its own failures and never rejects.
      void addFiles({
        prefs: () => this.config.prefs(),
        toast: (message, kind) => this.config.toast(message, kind),
        openSettings: () => this.config.openSettings('video'),
        addToProject: (asset) => this.putInProject(asset),
        convertSpeed: (speed) =>
          this.config.setPrefs({ ...this.config.prefs(), convertSpeed: speed }),
      }).finally(() => {
        button.disabled = false;
      });
    });
    return button;
  }

  /** Puts a file the library just got in the project's media list, as one step. */
  private putInProject(asset: AssetInfo): void {
    const base = this.config.state.committed;
    const media = withMedia(base.media, [
      { sha256: asset.sha256, type: asset.type, name: asset.name },
    ]);
    if (media === null) {
      this.config.toast(MEDIA_FULL, 'error');
      return;
    }
    if (media.length === base.media.length) return;
    this.config.state.commit({ media }, `Add ${asset.name} to the project`, false);
  }

  /** The button that opens the library's files to put some in the project. */
  private importButton(): HTMLElement {
    const button = el('button', {
      class: 'btn btn--sm',
      attrs: { type: 'button', 'data-media-import': '' },
    });
    button.append(icon('link', 'sm'), 'Library…');
    button.addEventListener('click', () => void importFromLibrary(this.config));
    return button;
  }

  /** What a row's menu offers for `asset`; a file the library no longer has cannot be deleted from it. */
  private menuOf(asset: AssetRef, item: LibraryItem, missing: boolean): DropdownItem[] {
    const items: DropdownItem[] = [
      {
        name: 'add',
        label: 'Add to timeline at the playhead',
        icon: 'plus',
        disabled: missing || isBeingAdded(item),
        run: () => void this.config.add(item),
      },
      {
        name: 'remove',
        label: 'Remove from project',
        icon: 'x',
        note: 'Del',
        run: () => void removeFromProject(this.config.state, asset),
      },
    ];
    if (!missing) {
      items.push({
        name: 'delete',
        label: 'Delete file from library…',
        icon: 'trash-2',
        danger: true,
        run: () => void deleteFromLibrary(this.config, asset),
      });
    }
    return items;
  }

  /** One file of the project. */
  private row(asset: AssetRef): HTMLElement {
    const { files } = this.config;
    const missing = !hasAsset(asset.sha256);
    const item: LibraryItem = { kind: 'file', sha256: asset.sha256 };
    const sound = mediaKind(asset.type) === 'Sound';
    const length = mediaLengths().get(asset.sha256);
    const thumb = el('div', { class: 'studio-file__thumb', attrs: { 'aria-hidden': 'true' } });
    if (!missing) thumb.append(files.thumbnail(asset.sha256));
    const kind = missing ? 'Missing' : mediaKind(asset.type);
    const detail = [
      kind,
      length === undefined ? null : formatLength(length),
      useText(mediaUse(this.config.state.project, asset.sha256)),
    ]
      .filter((part) => part !== null)
      .join(' · ');
    const add = el('button', {
      class: 'btn btn--sm btn--ghost studio-media__add',
      text: 'Add',
      attrs: {
        type: 'button',
        'data-media-use': asset.sha256,
        ...(missing || isBeingAdded(item) ? { disabled: '' } : {}),
      },
    });
    add.addEventListener('click', () => {
      // A sound is read for its length first: Add is off until the clip is made.
      add.disabled = true;
      void this.config.add(item).finally(() => {
        add.disabled = missing;
      });
    });
    const more = el(
      'button',
      {
        class: 'icon-btn icon-btn--sm studio-media__more',
        attrs: { type: 'button', 'aria-label': `Menu of ${asset.name}`, 'data-media-menu': '' },
      },
      [icon('ellipsis', 'sm')],
    );
    attachDropdown(more, this.menuOf(asset, item, missing), `media:${asset.sha256}`);
    const body = el('div', { class: 'studio-media__body' }, [
      el('span', { class: 'studio-media__name', text: assetName(asset.sha256) }),
      el('span', { class: 'studio-media__detail', text: detail }),
      missing
        ? el('span', { class: 'studio-media__offline', attrs: { 'data-offline': '' } }, [
            el('b', { text: 'Media offline' }),
            ' Restore it from the system trash, or replace it from a clip’s panel.',
          ])
        : null,
    ]);
    const row = el(
      'div',
      {
        class: 'studio-media',
        attrs: {
          'data-media': asset.sha256,
          'data-missing': String(missing),
          'data-kind': sound ? 'sound' : kind.toLowerCase(),
          'data-selected': String(this.selected === asset.sha256),
          tabindex: '0',
        },
      },
      [thumb, body, add, more],
    );
    row.addEventListener('click', (event) => {
      // The row's own buttons act by themselves.
      if ((event.target as Element).closest('button') !== null) return;
      this.select(asset.sha256, row);
    });
    row.addEventListener('focus', () => {
      this.selected = asset.sha256;
      this.mark(row);
    });
    row.addEventListener('keydown', (event) => {
      if (event.target !== row || (event.key !== 'Delete' && event.key !== 'Backspace')) return;
      event.preventDefault();
      event.stopPropagation();
      void removeFromProject(this.config.state, asset);
    });
    row.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      this.select(asset.sha256, row);
      openContextMenu(this.menuOf(asset, item, missing), event.clientX, event.clientY, row);
    });
    if (!missing) this.config.draggable(row, item);
    return row;
  }

  /** Selects the row of `sha256` (the keyboard goes to it, so that Delete acts on it). */
  private select(sha256: string, row: HTMLElement): void {
    this.selected = sha256;
    this.mark(row);
    row.focus();
  }

  /** Shows `row` as the selected one. */
  private mark(row: HTMLElement): void {
    const list = row.parentElement;
    for (const other of list?.querySelectorAll('[data-media]') ?? []) {
      other.setAttribute('data-selected', String(other === row));
    }
  }

  /** The tab's content for the project now. */
  render(): HTMLElement[] {
    const { state } = this.config;
    const assets = mediaRows(state.project, knownAssets(), assetName);
    // A selection of a file that is gone from the list is none.
    if (this.selected !== null && !assets.some((asset) => asset.sha256 === this.selected)) {
      this.selected = null;
    }
    this.keyboardInRow = document.activeElement?.closest('[data-media]') != null;
    const rows = assets.map((asset) => this.row(asset));
    if (this.keyboardInRow) {
      // The panel is drawn again whenever the project changes; the keyboard stays where it was.
      queueMicrotask(() => {
        const selected = rows.find((row) => row.dataset.media === this.selected);
        if (selected?.isConnected === true && !selected.contains(document.activeElement)) {
          selected.focus();
        }
      });
    }
    return [
      el('div', { class: 'studio-sec studio-media__head' }, [
        el('span', {
          text: `Media · ${assets.length} file${assets.length === 1 ? '' : 's'}`,
          attrs: { 'data-media-count': String(assets.length) },
        }),
        this.addFileButton(),
        this.importButton(),
      ]),
      ...(assets.length > 0
        ? rows
        : [
            el('p', {
              class: 'studio-empty',
              text: 'No pictures, videos or sounds yet. Add one with Add file….',
            }),
          ]),
      el('p', {
        class: 'studio-note',
        text: 'Drag a file onto a track of the timeline, or press Add. Select a file and press Del to remove it from the project. Replace a file from the panel of its clip.',
      }),
    ];
  }
}
