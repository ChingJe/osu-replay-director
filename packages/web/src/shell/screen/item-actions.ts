/**
 * What can be done to a library item from its "…" menu: show it in the system's file manager
 * (not for lazer's items, whose files are named by hash) and delete it to the trash (only
 * imported items: the osu! folders are read-only). Deleting asks first unless the user ticked
 * "Don't ask again".
 */

import type { LibraryItemKey } from '@ord/core';
import type { IndexedReplay, IndexedSet } from '../../library/library-index.ts';
import { IpcCallError, call } from '../../ipc.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { showToast } from '../../ui/toast.ts';
import { confirmDelete } from './library-dialogs.ts';
import { describeError } from '../../messages.ts';

/** Only imported items can be deleted. */
function isDeletable(id: string): boolean {
  return id.startsWith('imported:');
}

/** Imported and stable items can be shown in their folder; lazer's (named by hash) cannot. */
function isShowable(id: string): boolean {
  return id.startsWith('imported:') || id.startsWith('stable:');
}

export interface ItemActionsOptions {
  /** Whether to ask before deleting (`LibraryPrefs.confirmDelete`). */
  confirmDelete(): boolean;
  /** The user ticked "Don't ask again". */
  stopConfirming(): void;
  /** The listed set `id`, for the confirmation's text. */
  findSet(id: string): IndexedSet | undefined;
  /** `item` is about to be deleted (confirmed): let go of what uses its files. */
  beforeDelete(item: LibraryItemKey): void;
  /** Opens the replay's play with the studio open. */
  openInStudio(replay: IndexedReplay): void;
  /** The vertical version the replay opens with; null when it has none, or it is not known yet. */
  verticalVersion(replay: IndexedReplay): string | null;
  /** Opens the vertical version `id` in the studio; null: makes it there. */
  openVertical(replay: IndexedReplay, id: string | null): void;
  /** Asks for a replay to compare the replay with, and opens the project made of the two. */
  compare(replay: IndexedReplay): void;
  onError(error: unknown): void;
}

export class ItemActions {
  private readonly options: ItemActionsOptions;

  constructor(options: ItemActionsOptions) {
    this.options = options;
  }

  replayMenu(replay: IndexedReplay): DropdownItem[] {
    const open: DropdownItem = {
      label: 'Open in studio',
      icon: 'film',
      name: 'open-in-studio',
      disabled: replay.difficulty === null,
      run: () => this.options.openInStudio(replay),
    };
    const id = this.options.verticalVersion(replay);
    const vertical: DropdownItem = {
      label: id === null ? 'Make vertical version' : 'Open vertical version',
      icon: 'film',
      name: 'vertical-version',
      disabled: replay.difficulty === null,
      run: () => this.options.openVertical(replay, id),
    };
    const compare: DropdownItem = {
      label: 'Compare with…',
      icon: 'user',
      name: 'compare',
      disabled: replay.difficulty === null,
      separated: true,
      run: () => this.options.compare(replay),
    };
    return [
      open,
      vertical,
      compare,
      ...this.menu({ kind: 'replays', id: replay.id }, 'Delete', () => this.deleteReplay(replay)),
    ];
  }

  setMenu(setId: string): DropdownItem[] {
    return this.menu({ kind: 'songs', id: setId }, 'Delete beatmap set', () =>
      this.deleteSet(setId),
    );
  }

  deleteReplay(replay: IndexedReplay): void {
    if (!isDeletable(replay.id)) return;
    const beatmap = replay.difficulty
      ? ` of ${replay.difficulty.info.title} [${replay.difficulty.info.version}]`
      : '';
    this.remove({ kind: 'replays', id: replay.id }, 'the replay', 'Delete this replay?', [
      `${replay.player ?? 'Unknown player'}’s play${beatmap} is removed from the library.`,
    ]);
  }

  deleteSet(setId: string): void {
    if (!isDeletable(setId)) return;
    const set = this.options.findSet(setId);
    this.remove({ kind: 'songs', id: setId }, 'the beatmap set', 'Delete this beatmap set?', [
      `${set ? `${set.info.artist} - ${set.info.title}` : 'The set'} and its difficulties are removed from the library.`,
      'Its replays are kept: they are listed as replays without a beatmap until it is imported again.',
    ]);
  }

  private menu(item: LibraryItemKey, deleteLabel: string, onDelete: () => void): DropdownItem[] {
    const items: DropdownItem[] = [];
    if (!item.id.startsWith('lazer:')) {
      items.push({
        label: 'Show in folder',
        icon: 'folder-open',
        name: 'show-in-folder',
        disabled: !isShowable(item.id),
        run: () => {
          call('shell.showItem', item).catch((error: unknown) => this.options.onError(error));
        },
      });
    }
    const deletable = isDeletable(item.id);
    items.push({
      label: deleteLabel,
      icon: 'trash-2',
      name: 'delete',
      danger: true,
      disabled: !deletable,
      ...(deletable ? {} : { note: 'Read-only' }),
      run: onDelete,
    });
    return items;
  }

  private remove(item: LibraryItemKey, what: string, title: string, text: string[]): void {
    const run = (): void => {
      this.options.beforeDelete(item);
      call('library.delete', { items: [item] })
        .then((results) => {
          for (const result of results) {
            if (result.ok) showToast(`Deleted ${what}.`, 'success');
            else {
              const error = new IpcCallError(result.error.code, result.error.message);
              showToast(describeError(error), 'error');
            }
          }
        })
        .catch((error: unknown) => this.options.onError(error));
    };
    if (!this.options.confirmDelete()) {
      run();
      return;
    }
    confirmDelete({
      title,
      text,
      onConfirm: (dontAskAgain) => {
        if (dontAskAgain) this.options.stopConfirming();
        run();
      },
    });
  }
}
