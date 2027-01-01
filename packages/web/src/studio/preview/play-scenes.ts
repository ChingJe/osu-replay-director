/**
 * The play's scene data, for the scenes the studio's preview and the thumbnail draw: made once,
 * when it is first asked for, from the playback's run of the whole play, the widgets' sources (the
 * pp, the player's profile) and, with the osu! API, the website's beatmap, the player's best
 * scores and avatar, as an export of the play gets them. Data that could not be made is not tried
 * again until the playback session changes; data made is made again when the leaderboard shown
 * changes (the scenes show the rank and the board).
 */

import { DEFAULT_BOARD_QUERY } from '@ord/core';
import type { PictureRef } from '@ord/core';
import { playSceneInput } from '../../export/scene-play.ts';
import type { PlayTarget } from '../../playback/load.ts';
import type { PlaybackSession } from '../../playback/session.ts';
import { difficultyMd5 } from '../../playback/feed-widgets.ts';
import { buildSceneData, sceneDataFor } from '../../scenes/build-scene-data.ts';
import type { CardSource } from '../../scenes/card-source.ts';
import {
  loadCoverRefs,
  loadSceneOnline,
  loadScenePictureRefs,
} from '../../scenes/scene-sources.ts';
import type { PlaybackSetup } from '../../playback/playback-setup.ts';

/**
 * The play's scene data, and where the player's avatar is (`ord://picture/…`). The data is the
 * same for every card but the place on the leaderboard, which each card ranks among its own board
 * (`dataFor`); `data` is that of the default board (what a card with no Data of its own shows).
 */
export interface PlayScenes extends CardSource {
  /** Downloads the pictures at `urls` (covers of the scores a card lists that the data has none of). */
  covers(urls: readonly string[]): Promise<PictureRef[]>;
}

/** What the scene data of a play is made from of its run. */
type ScenesRun = Pick<PlaybackSession, 'result' | 'record' | 'widgetFeed' | 'widgetSources'>;

/** How long a thumbnail waits for the widgets' sources before it is drawn without them, ms. */
const SOURCES_WAIT_MS = 20_000;
const SOURCES_POLL_MS = 100;

/** Waits until the sources of the widgets have loaded or failed; `false` when `stopped` says so first. */
async function sourcesSettled(
  session: () => Pick<ScenesRun, 'widgetFeed'> | null,
  stopped: () => boolean,
): Promise<boolean> {
  for (;;) {
    if (stopped()) return false;
    const current = session();
    if (current !== null && current.widgetFeed?.isSettled !== false) return true;
    await new Promise((resolve) => setTimeout(resolve, SOURCES_POLL_MS));
  }
}

export function sourcesInTime(session: () => PlaybackSession | null): Promise<boolean> {
  const started = performance.now();
  return sourcesSettled(session, () => performance.now() - started > SOURCES_WAIT_MS);
}

/**
 * Makes the scene data of the play `setup` plays (`session` is the current one: Auto's is made
 * again when Auto is), as an export of it would, however long its sources take: null when it
 * cannot be made, or when `signal` aborts first.
 */
export async function loadPlayScenes(parts: {
  readonly setup: Pick<PlaybackSetup, 'data' | 'rules' | 'replay'>;
  readonly target: PlayTarget;
  readonly signal: AbortSignal;
  /** Whether the player's best scores are asked for: a card of two plays lists none. */
  readonly bestScores: boolean;
  session(): ScenesRun | null;
}): Promise<PlayScenes | null> {
  const { signal } = parts;
  if (!(await sourcesSettled(parts.session, () => signal.aborted))) return null;
  const session = parts.session()!;
  const widgets = session.widgetSources;
  if (widgets == null) return null;
  const { data, rules, replay } = parts.setup;
  const feed = session.widgetFeed;
  // The playback looked the difficulty up already: the library's whole listing is not asked for
  // again at each change of the boards. A lookup that found nothing is tried again, as the
  // library may not have listed the difficulty yet.
  const md5 =
    replay?.beatmapMd5 ?? (await feed?.md5Of(parts.target)) ?? (await difficultyMd5(parts.target));
  const { onlineBeatmap, topPlays, avatarUrl } = await loadSceneOnline(
    widgets,
    feed ?? null,
    md5,
    parts.bestScores,
  );
  if (signal.aborted) return null;
  const input = {
    widgets,
    ...playSceneInput({
      play: { data, rules, replay },
      result: session.result,
      record: session.record,
    }),
    onlineBeatmap,
    topPlays,
  };
  const sceneData = buildSceneData({
    ...input,
    board: widgets.boards(DEFAULT_BOARD_QUERY),
    pictures: [],
  });
  if (signal.aborted) return null;
  // The pictures in view depend on the place this play takes among the best scores.
  const pictures = await loadScenePictureRefs(
    md5 === null ? null : widgets.player,
    sceneData.online?.topPlays ?? [],
    sceneData.online?.topPlayIndex ?? null,
    feed ?? null,
  );
  if (signal.aborted) return null;
  const dataFor = sceneDataFor({ ...input, pictures });
  const covers = (urls: readonly string[]) => loadCoverRefs(urls, feed ?? null);
  return { data: dataFor(DEFAULT_BOARD_QUERY), dataFor, avatarUrl, covers };
}

/** The scene data of the plays `loads` make, the first one's with the second's; null without all of it. */
export async function scenesOfPlays(
  loads: readonly Promise<PlayScenes | null>[],
): Promise<PlayScenes | null> {
  const [first, second] = await Promise.all(loads);
  if (first == null || second === null) return null;
  return second === undefined ? first : { ...first, second };
}

export interface PlayScenesCacheConfig {
  /**
   * Makes the play's scene data (called once, and again only after it failed and `source`
   * changed); `signal` aborts when the cache is destroyed.
   */
  load(signal: AbortSignal): Promise<PlayScenes | null>;
  /** What the scene data is made from now (the playback session), compared by identity. */
  source(): unknown;
  /** What the boards the scene data shows are made of now, compared by identity: made again when it changes. */
  board(): unknown;
}

export class PlayScenesCache {
  private readonly config: PlayScenesCacheConfig;
  private scenes: Promise<PlayScenes | null> | null = null;
  /** The leaderboard `scenes` was started with. */
  private board: unknown = null;
  /** The source the scene data last failed to be made from; it is not tried again from it. */
  private failed: { readonly source: unknown } | null = null;
  /** The scene data made last, from the source `lastSource` (what the last start was made from). */
  private lastMade: PlayScenes | null = null;
  private lastSource: unknown = null;
  private readonly abort = new AbortController();
  private destroyed = false;

  constructor(config: PlayScenesCacheConfig) {
    this.config = config;
  }

  /**
   * The play's scene data and the player's avatar, as the scenes show them: made once; null when
   * they cannot be (now, or from this source).
   */
  playScenes(): Promise<PlayScenes | null> {
    const source = this.config.source();
    if (this.scenes !== null && this.board === this.config.board() && this.lastSource === source) {
      return this.scenes;
    }
    // Data made from another source is not the play's of this one.
    if (source !== this.lastSource) this.lastMade = null;
    this.lastSource = source;
    if (this.failed !== null && this.failed.source === source) return Promise.resolve(null);
    this.board = this.config.board();
    // An answer of a load made from a source that has since changed says nothing of this one.
    const stale = (): boolean => this.config.source() !== source;
    const failed = (): PlayScenes | null => {
      if (this.destroyed) return null;
      // Only the load that is current: one a newer board replaced leaves the newer alone.
      const current = this.scenes === loading;
      if (stale()) {
        if (current) this.scenes = null;
        return null;
      }
      // Data made again that cannot be leaves the data made before, which is still the play's:
      // it stands for this board too until the next change of the boards.
      if (this.lastMade !== null) return this.lastMade;
      this.failed = { source };
      if (current) this.scenes = null;
      return null;
    };
    const loading: Promise<PlayScenes | null> = this.config.load(this.abort.signal).then(
      (scenes) => {
        if (this.destroyed) return null;
        if (scenes === null) return failed();
        if (stale()) return scenes;
        // A load that succeeds, whenever it settles, ends a failure a newer load recorded.
        this.failed = null;
        // A load a newer board replaced does not take the place of what the newer one made.
        if (this.scenes === loading || this.lastMade === null) this.lastMade = scenes;
        return scenes;
      },
      (error: unknown) => {
        console.error('The scenes cannot be shown:', error);
        return failed();
      },
    );
    this.scenes = loading;
    return loading;
  }

  /** Data that could not be made is tried again when it is next asked for. */
  retry(): void {
    this.failed = null;
  }

  destroy(): void {
    this.destroyed = true;
    this.abort.abort();
  }
}
