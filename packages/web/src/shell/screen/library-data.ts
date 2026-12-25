/**
 * The library screen's data: the lists read from the main process (indexed), filtered and
 * sorted for the screen's state, and kept up to date. Refreshes may overlap; only the latest
 * one is shown. While the library moves to another folder nothing is read.
 */

import type { ImportResult, SkinInfo } from '@ord/core';
import { call } from '../../ipc.ts';
import { buildIndex } from '../../library/library-index.ts';
import type { LibraryIndex } from '../../library/library-index.ts';
import { queryBeatmaps, queryReplays } from '../../library/query.ts';
import type { BeatmapResults, ReplayResults } from '../../library/query.ts';
import { describeIpcError } from '../../messages.ts';
import { showToast } from '../../ui/toast.ts';
import { reconcileReplay, reconcileSelection, setIndexOf } from './library-state.ts';
import type { ScreenState, Selection } from './library-state.ts';

export interface LibraryDataHost {
  /** The screen's state, which the results are filtered and sorted by. */
  state(): ScreenState;
  /** The state with the selection kept to what the new results list. */
  setState(state: ScreenState): void;
  /** New results to show. */
  render(): void;
  /** The skins were listed (with every refresh, before the results are worked out). */
  onSkins(skins: readonly SkinInfo[]): void;
  /** A refresh was shown; `firstShow` for the first one. */
  onListed(firstShow: boolean): void;
  /** Files were imported. */
  onImported(results: readonly ImportResult[]): void;
  /**
   * Whether importing the files `tokens` name keeps the videos of the beatmap sets in them;
   * null when the user cancels the import.
   */
  chooseVideos(tokens: readonly string[]): Promise<boolean | null>;
  /** Selects a beatmap set that the results list. */
  selectSet(setId: string): void;
  /**
   * A source is read for the first time (see `readingFirstTime`): the lists may be only what has
   * been found so far.
   */
  reading(): boolean;
}

/** What was selected before the first, partial list was shown, and what that list changed it to. */
interface Remembered {
  readonly selection: Selection | null;
  readonly replayId: string | null;
  chosen: { readonly selection: Selection | null; readonly replayId: string | null } | null;
}

const sameSelection = (a: Selection | null, b: Selection | null): boolean =>
  a === b || (a !== null && b !== null && a.setId === b.setId && a.md5 === b.md5);

export class LibraryData {
  index: LibraryIndex = buildIndex([], []);
  beatmaps: BeatmapResults;
  replays: ReplayResults;
  /** The lists were read at least once. */
  listed = false;
  /** The first list that is not a partial one was shown (see {@link refresh}). */
  private restored = false;
  /** The selection of the first, partial list: restored once the full list is there. */
  private remembered: Remembered | null = null;
  /** The library is moving: nothing is read or played. */
  moving = false;
  private disposed = false;
  /** Numbers the refreshes in the order they start; only the latest one is shown. */
  private refreshesStarted = 0;
  private refreshShown = 0;
  /** The set an import brought that no shown list has had yet; null when there is none. */
  private imported: {
    readonly setId: string;
    /** What was selected when the import was asked for. */
    readonly selection: Selection | null;
    /** The number of the last refresh started before the import answered. */
    readonly refreshes: number;
  } | null = null;
  private readonly host: LibraryDataHost;

  constructor(host: LibraryDataHost) {
    this.host = host;
    const state = host.state();
    this.beatmaps = queryBeatmaps(this.index, state.filter, state.beatmapSort, Date.now());
    this.replays = queryReplays(this.index, state.filter, state.replaySort, Date.now());
  }

  async refresh(): Promise<void> {
    if (this.moving) return;
    const number = ++this.refreshesStarted;
    const [nextSets, nextSkins, nextReplays] = await Promise.all([
      call('library.listBeatmapSets', {}),
      call('library.listSkins', {}),
      call('library.listReplays', {}),
    ]);
    // A refresh that started later shows newer lists.
    if (this.disposed || number !== this.refreshesStarted) return;
    this.refreshShown = number;
    this.index = buildIndex(nextSets, nextReplays);
    this.host.onSkins(nextSkins);
    // While a source is read for the first time the list may be partial (its sets, without its
    // replays): what was selected before is not in it yet, and neither scroll nor selection are
    // restored until the full list is there.
    const reading = this.host.reading();
    if (reading && !this.restored && this.remembered === null) {
      const { selection, replayId } = this.host.state();
      this.remembered = { selection, replayId, chosen: null };
    }
    const { selection: selectedBefore } = this.host.state();
    if (!reading && this.remembered !== null) this.restoreRemembered();
    const firstShow = !this.restored && !reading;
    if (firstShow) this.restored = true;
    this.listed = true;
    this.recompute(false);
    if (reading && this.remembered !== null && this.remembered.chosen === null) {
      const { selection, replayId } = this.host.state();
      this.remembered.chosen = { selection, replayId };
    }
    this.selectImported(selectedBefore);
    this.host.onListed(firstShow);
  }

  /**
   * Selects the imported set once the shown list has it. A selection made since the import was
   * asked for wins, and so does the first list asked for after it answered.
   */
  private selectImported(selection: Selection | null): void {
    const { imported } = this;
    if (imported === null) return;
    const moved = imported.selection !== null && !sameSelection(selection, imported.selection);
    const known = this.index.sets.some((set) => set.id === imported.setId);
    if (!moved && !known && this.refreshShown <= imported.refreshes) return;
    this.imported = null;
    if (!moved && setIndexOf(this.beatmaps, imported.setId) >= 0) {
      this.host.selectSet(imported.setId);
    }
  }

  /**
   * Puts back what was selected before the partial list, unless the selection was changed since
   * (it is no longer what the partial list chose).
   */
  private restoreRemembered(): void {
    const { remembered } = this;
    this.remembered = null;
    if (remembered?.chosen == null) return;
    const state = this.host.state();
    this.host.setState({
      ...state,
      selection: sameSelection(state.selection, remembered.chosen.selection)
        ? remembered.selection
        : state.selection,
      replayId:
        state.replayId === remembered.chosen.replayId ? remembered.replayId : state.replayId,
    });
  }

  /** Imports the files `tokens` name (from the import dialog or `library.dropFiles`). */
  async importFiles(tokens: string[]): Promise<void> {
    if (tokens.length === 0) return;
    if (this.moving) {
      showToast(describeIpcError({ code: 'LIBRARY_MOVING', message: '' }), 'info');
      return;
    }
    const videos = await this.host.chooseVideos(tokens);
    if (videos === null || this.disposed) return;
    const refreshesBefore = this.refreshesStarted;
    const { selection } = this.host.state();
    const results: ImportResult[] = await call('library.import', { tokens, videos });
    if (this.disposed) return;
    this.host.onImported(results);
    const firstSet = results.find((result) => result.ok && result.type === 'beatmapset');
    if (!firstSet?.ok) return;
    this.imported = { setId: firstSet.id, selection, refreshes: this.refreshesStarted };
    // The main process announces the change, and the refresh that follows selects the new
    // set. When that refresh has already been shown, select it now.
    if (this.refreshShown > refreshesBefore) this.selectImported(this.host.state().selection);
  }

  /**
   * Filters and sorts again and shows the results. `strict` (the filter changed) moves the
   * selection off a difficulty that no longer matches.
   */
  recompute(strict: boolean): void {
    const now = Date.now();
    const state = this.host.state();
    this.beatmaps = queryBeatmaps(this.index, state.filter, state.beatmapSort, now);
    this.replays = queryReplays(this.index, state.filter, state.replaySort, now);
    this.host.setState({
      ...state,
      selection: reconcileSelection(this.beatmaps, state.selection, strict),
      replayId: reconcileReplay(this.replays.replays, state.replayId),
    });
    this.host.render();
  }

  dispose(): void {
    this.disposed = true;
  }
}
