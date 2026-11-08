/**
 * The library's Media tab: the project's media list and the files it uses (the pictures and
 * videos of its elements, the sound files of its sound clips), each with its kind, its length
 * and how much of the project uses it; a file the library lost is red. A row is dragged onto a
 * track of the timeline, added with its Add button, or taken out of the project (its menu,
 * a right-click, or Delete with the row selected). Pictures, videos and sound files are added
 * to the project with the buttons at the top (the open dialog).
 */

import { AUDIO_TYPES, VIDEO_TYPES } from '@ord/core';
import type { AssetRef } from '@ord/core';
import { assetName, hasAsset, knownAssets, mediaLengths } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { attachDropdown, openContextMenu } from '../ui/dropdown.ts';
import type { DropdownItem } from '../ui/dropdown.ts';
import { icon } from '../ui/icons.ts';
import { isBeingAdded } from './library-add.ts';
import type { LibraryItem } from './library-add.ts';
import { deleteFromLibrary } from './media-delete.ts';
import { importFromLibrary } from './media-import.ts';
import type { DeleteHost } from './media-delete.ts';
import { removeFromProject } from './media-remove.ts';
import { mediaRows, mediaUse, useText } from './media-rows.ts';
import type { FileChooser } from './options-form.ts';
import type { StudioState } from './studio-state.ts';
import { formatLength } from './timeline/labels.ts';

export interface MediaTabConfig extends Pick<DeleteHost, 'projectId'> {
  readonly state: StudioState;
  readonly files: FileChooser;
  /** Puts `item` on the timeline (a button pressed); settles once it is, or why not is said. */
  add(item: LibraryItem): Promise<void>;
  /** Makes `node` draggable onto a track as `item`. */
  draggable(node: HTMLElement, item: LibraryItem): void;
}

const PICTURE_TYPES = ['png', 'jpeg', 'webp', 'gif'] as const;
const KIND_NAMES = ['Picture', 'Video', 'Sound'] as const;

/** Whether `type` is a kind of sound file. */
const isSound = (type: AssetRef['type']): boolean =>
  (AUDIO_TYPES as readonly string[]).includes(type);

/** "Picture", "Video" or "Sound": the kind of file a row is. */
function kindOf(type: AssetRef['type']): (typeof KIND_NAMES)[number] {
  if (isSound(type)) return 'Sound';
  return (VIDEO_TYPES as readonly string[]).includes(type) ? 'Video' : 'Picture';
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

  /** A button that chooses a file of `types` and adds it to the timeline. */
  private addButton(label: string, name: string, types: readonly AssetRef['type'][]): HTMLElement {
    const button = el('button', {
      class: 'btn btn--sm',
      attrs: { type: 'button', 'data-media-add': name },
    });
    button.append(icon('plus', 'sm'), label);
    button.addEventListener('click', () => {
      button.disabled = true;
      // `pick` tells the user of its own failures and never rejects.
      void this.config.files
        .pick(types)
        .then((sha256) => (sha256 === null ? undefined : this.config.add({ kind: 'file', sha256 })))
        .finally(() => {
          button.disabled = false;
        });
    });
    return button;
  }

  /** The button that opens the library's files to put some in the project. */
  private importButton(): HTMLElement {
    const button = el('button', {
      class: 'btn btn--sm',
      attrs: { type: 'button', 'data-media-import': '' },
    });
    button.append(icon('plus', 'sm'), 'Import from library…');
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
    const sound = isSound(asset.type);
    const length = mediaLengths().get(asset.sha256);
    const thumb = el('div', { class: 'studio-file__thumb', attrs: { 'aria-hidden': 'true' } });
    if (!missing) thumb.append(files.thumbnail(asset.sha256));
    const kind = missing ? 'Missing' : kindOf(asset.type);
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
      el('div', { class: 'studio-actions' }, [
        this.addButton('Picture or video…', 'visual', [...PICTURE_TYPES, ...VIDEO_TYPES]),
        this.addButton('Audio…', 'audio', AUDIO_TYPES),
      ]),
      el('div', { class: 'studio-sec studio-media__head' }, [
        el('span', {
          text: `Media · ${assets.length} file${assets.length === 1 ? '' : 's'}`,
          attrs: { 'data-media-count': String(assets.length) },
        }),
        this.importButton(),
      ]),
      ...(assets.length > 0
        ? rows
        : [
            el('p', {
              class: 'studio-empty',
              text: 'No pictures, videos or sounds yet. Add one with the buttons above.',
            }),
          ]),
      el('p', {
        class: 'studio-note',
        text: 'Drag a file onto a track of the timeline, or press Add. Select a file and press Del to remove it from the project. Replace a file from the panel of its clip.',
      }),
    ];
  }
}
