/**
 * The library's Media tab: the files the project uses (the pictures and videos of its elements,
 * the sound files of its sound clips), with their kind and length; a file the library lost is red.
 * Pictures, videos and sound files are added to the project with the buttons at the top (the
 * open dialog) or with the "Add" of a row (once more), or dragged onto a track of the timeline.
 */

import { AUDIO_TYPES, VIDEO_TYPES } from '@ord/core';
import type { AssetRef } from '@ord/core';
import { assetName, hasAsset, knownAssets, mediaLengths } from '../assets/asset-catalogue.ts';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { isBeingAdded } from './library-add.ts';
import type { LibraryItem } from './library-add.ts';
import { mediaRows, mediaUse, useText } from './media-rows.ts';
import type { FileChooser } from './options-form.ts';
import type { StudioState } from './studio-state.ts';
import { formatLength } from './timeline/labels.ts';

export interface MediaTabConfig {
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
      class: 'btn btn--sm btn--ghost',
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
    const row = el(
      'div',
      {
        class: 'studio-media',
        attrs: {
          'data-media': asset.sha256,
          'data-missing': String(missing),
          'data-kind': sound ? 'sound' : kind.toLowerCase(),
        },
      },
      [
        thumb,
        el('div', { class: 'studio-media__body' }, [
          el('span', { class: 'studio-media__name', text: assetName(asset.sha256) }),
          el('span', { class: 'studio-media__detail', text: detail }),
        ]),
        add,
      ],
    );
    if (!missing) this.config.draggable(row, item);
    return row;
  }

  /** The tab's content for the project now. */
  render(): HTMLElement[] {
    const { state } = this.config;
    const assets = mediaRows(state.project, knownAssets(), assetName);
    return [
      el('div', { class: 'studio-actions' }, [
        this.addButton('Picture or video…', 'visual', [...PICTURE_TYPES, ...VIDEO_TYPES]),
        this.addButton('Audio…', 'audio', AUDIO_TYPES),
      ]),
      el('div', { class: 'studio-sec', text: 'In this project' }),
      ...(assets.length > 0
        ? assets.map((asset) => this.row(asset))
        : [
            el('p', {
              class: 'studio-empty',
              text: 'No pictures, videos or sounds yet. Add one with the buttons above.',
            }),
          ]),
      el('p', {
        class: 'studio-note',
        text: 'Drag a file onto a track of the timeline, or press Add. Replace a file from the panel of its clip.',
      }),
    ];
  }
}
