/**
 * The library screen's data: the lists read from the main process (indexed), filtered and
 * sorted for the screen's state, and kept up to date. Refreshes may overlap; only the latest
 * one is shown. While the library moves to another folder nothing is read.
 */

import type { ImportResult, SkinInfo } from '@ord/core';
import { call } from '../ipc.ts';
import { buildIndex } from '../library/library-index.ts';
import type { LibraryIndex } from '../library/library-index.ts';
import { queryBeatmaps, queryReplays } from '../library/query.ts';
import type { BeatmapResults, ReplayResults } from '../library/query.ts';
import { reconcileReplay, reconcileSelection, setIndexOf } from './library-state.ts';
import type { ScreenState } from './library-state.ts';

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
}

export class LibraryData {
  index: LibraryIndex = buildIndex([], []);
  beatmaps: BeatmapResults;
  replays: ReplayResults;
  /** The lists were read at least once. */
  listed = false;
  /** The library is moving: nothing is read or played. */
  moving = false;
  private disposed = false;
  /** Numbers the refreshes in the order they start; only the latest one is shown. */
  private refreshesStarted = 0;
  private refreshShown = 0;
  /** A beatmap set just imported, to select as soon as a refresh lists it. */
  private pendingSetId: string | null = null;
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
    const firstShow = !this.listed;
    this.listed = true;
    this.recompute(false);
    if (this.pendingSetId !== null && setIndexOf(this.beatmaps, this.pendingSetId) >= 0) {
      this.host.selectSet(this.pendingSetId);
      this.pendingSetId = null;
    }
    this.host.onListed(firstShow);
  }

  /** Imports the files `tokens` name (from the import dialog or `library.dropFiles`). */
  async importFiles(tokens: string[]): Promise<void> {
    if (tokens.length === 0 || this.moving) return;
    const videos = await this.host.chooseVideos(tokens);
    if (videos === null || this.disposed) return;
    const refreshesBefore = this.refreshesStarted;
    const results: ImportResult[] = await call('library.import', { tokens, videos });
    if (this.disposed) return;
    this.host.onImported(results);
    // The main process announces the change, and the refresh that follows selects the new
    // set. When that refresh has already been shown, select it now.
    const firstSet = results.find((result) => result.ok && result.type === 'beatmapset');
    if (!firstSet?.ok) return;
    if (this.refreshShown > refreshesBefore && setIndexOf(this.beatmaps, firstSet.id) >= 0)
      this.host.selectSet(firstSet.id);
    else this.pendingSetId = firstSet.id;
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
