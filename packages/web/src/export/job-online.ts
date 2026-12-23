/**
 * What an export job keeps of the osu! website's answers (`ExportJob.online`): what the preview
 * was told, the player's best scores when the video shows scenes (asked for once, when the job
 * is made), and the profile pictures of only the players the video draws, so that a job names
 * no picture it does not need (and a cleared cache cannot fail a video that draws none).
 */

import {
  MAX_PICTURES,
  playerValues,
  sceneOnline,
  shownPictureReads,
  shownTopPlaysFrom,
  topPlayCoverUrls,
} from '@ord/core';
import type {
  AvatarRef,
  BoardQuery,
  ExportBoard,
  ExportOnline,
  OsuScore,
  OsuUser,
  SceneData,
} from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import { packSourceOf } from '../render/pack/installed-packs.ts';
import type { PackSource } from '../render/pack/pack-resources.ts';
import { loadPictures, loadScenePictures } from '../playback/online-pictures.ts';
import { NO_ONLINE } from '../playback/online-play.ts';
import type { Ask, OnlineParts } from '../playback/online-play.ts';
import type { WidgetFeed } from '../playback/widget-sources.ts';
import type { ScenePlay } from '../scenes/build-scene-data.ts';

/**
 * Whether the time line shows scenes (the cards and the results, which show the player's picture
 * and place the play among their best) or a failure (drawn from the scene data too).
 */
export function timelineNeedsScenes(timeline: Readonly<EditTimeline>): boolean {
  return timeline.video.some(
    (track) =>
      !track.disabled &&
      track.clips.some((clip) => !clip.disabled && (clip.kind === 'scene' || clip.kind === 'fail')),
  );
}

/** The element clips that are drawn: enabled, on a track that is on. */
function drawnClips(timeline: Readonly<EditTimeline>): ElementClip[] {
  return timeline.video.flatMap((track) =>
    track.disabled
      ? []
      : track.clips.filter(
          (clip): clip is ElementClip => clip.kind === 'element' && !clip.disabled,
        ),
  );
}

/**
 * The pictures of `online` that a video of `timeline` draws, each once: the player's when an
 * element whose style reads it (the application's or an installed pack's) or a scene is drawn,
 * and every player's of the leaderboard when a leaderboard whose style reads the pictures of its
 * rows is drawn. `packOf` finds the pack behind a style id.
 */
export function drawnAvatars(
  online: Pick<ExportOnline, 'boards' | 'player' | 'avatars'>,
  timeline: Readonly<EditTimeline>,
  packOf: (styleId: string) => PackSource | undefined = packSourceOf,
): AvatarRef[] {
  let board = false;
  let player = timelineNeedsScenes(timeline);
  for (const clip of drawnClips(timeline)) {
    const pack = packOf(clip.styleId);
    if (pack === undefined) continue;
    const reads = shownPictureReads(pack.manifest, clip.options);
    if (reads.player) player = true;
    if (reads.rows && clip.type === 'leaderboard') board = true;
  }
  const wanted = new Set<number>();
  // The live row of a board is the player's.
  if ((player || board) && online.player !== null) wanted.add(online.player.userId);
  if (board) {
    for (const { scores } of online.boards) {
      for (const score of scores ?? []) wanted.add(score.user.userId);
    }
  }
  // A job names at most MAX_PICTURES profile pictures: the player's first, then the boards' in order.
  return online.avatars
    .filter((avatar) => wanted.has(avatar.userId))
    .slice(0, MAX_PICTURES)
    .map((avatar) => ({ ...avatar }));
}

/**
 * The covers the results cards that list best scores of their own draw, which `have` (the
 * addresses already kept) lacks: the card's list is not the website's, so the rows in view are not
 * those the data's covers were chosen for.
 */
function ownCoverUrls(
  timeline: Readonly<EditTimeline>,
  online: SceneData['online'],
  player: OsuUser | null,
  playPp: number | null,
  have: ReadonlySet<string>,
): string[] {
  const urls = new Set<string>();
  for (const card of cardClipsOf(timeline)) {
    if (card.scene !== 'results' || card.topPlays === undefined) continue;
    const shown = shownTopPlaysFrom({
      online,
      own: card.topPlays,
      playPp,
      player: playerValues(card.player, { name: '', online: player }),
      typedPp: card.player !== undefined && Object.hasOwn(card.player, 'pp'),
    });
    for (const url of topPlayCoverUrls(shown)) if (!have.has(url)) urls.add(url);
  }
  return [...urls];
}

/**
 * The website's data of a play as a job keeps it: `parts` (what the preview was told; null when
 * nothing, as without the API) and, when `timeline` shows scenes, the player's `bestScores` and
 * the pictures the scenes show (the player's cover and badges, the covers of the best scores in
 * view around the place `play` takes among them; when `play` is not known, the covers of the
 * first nine rows).
 * Every picture of `parts` is kept: the job's maker leaves out those its video does not draw
 * (`drawnAvatars`).
 */
export async function jobOnline(
  ask: Ask,
  parts: Readonly<OnlineParts> | null,
  bestScores: () => Promise<OsuScore[] | null>,
  boards: readonly Readonly<ExportBoard>[],
  timeline: Readonly<EditTimeline>,
  play: Readonly<ScenePlay> | null = null,
): Promise<ExportOnline> {
  if (parts === null) return structuredClone(NO_ONLINE) as ExportOnline;
  if (!timelineNeedsScenes(timeline)) {
    return structuredClone({ ...parts, boards: [...boards], topPlays: null, pictures: [] });
  }
  const topPlays = await bestScores();
  const place =
    play === null
      ? null
      : sceneOnline({
          player: parts.player,
          // Only the best scores are read from this; the place on a leaderboard is not.
          board: null,
          topPlays,
          beatmap: parts.beatmap,
          pp: play.pp,
          score: null,
          failed: play.failed,
          mods: play.mods,
          client: play.client,
        });
  const kept = await loadScenePictures(
    ask,
    parts.player,
    place?.topPlays ?? topPlays ?? [],
    place?.topPlayIndex ?? null,
  );
  const more = await loadPictures(
    ask,
    ownCoverUrls(
      timeline,
      place ?? null,
      parts.player,
      play?.pp ?? null,
      new Set(kept.map((picture) => picture.url)),
    ),
  );
  const pictures = [...kept, ...more].slice(0, MAX_PICTURES);
  return structuredClone({ ...parts, boards: [...boards], topPlays, pictures });
}

/** How long a job waits for the website before it takes what is had. */
const ONLINE_WAIT_MS = 30_000;
const REST_WAIT_MS = 30_000;

/** How {@link previewOnline} waits for a preview's online data. */
export interface PreviewWait {
  /** Called when the data is not settled yet, to say so. */
  waiting: () => void;
  /** Whether the playback asked of is still the one open; asked again after every wait. */
  open: () => boolean;
  /**
   * The boards the video asks of the website now: the job keeps those. A function is asked once
   * `judge` is done, so that what it says of the cards is in it.
   */
  boards: readonly Readonly<BoardQuery>[] | (() => readonly Readonly<BoardQuery>[]);
  /**
   * Works out what the cards draw before the boards are asked for (the cards that draw no place
   * ask for none); inside the same wait as the rest, and it is not waited for beyond it.
   */
  judge?: () => Promise<unknown>;
  /** The website is waited for this long (ms). */
  waitMs?: number;
  /** How much longer what is worked out here may take after that (ms). */
  restMs?: number;
  /** Asks the website again for what it did not give, or only an expired answer (`WidgetFeed.askAgain`). */
  askAgain?: boolean;
  /** What the playback shows of the play now (its pp, whether it failed); null when not known. */
  play?: () => Readonly<ScenePlay> | null;
}

/**
 * What a job of the preview keeps of the website's data: the `feed`'s once it has settled (the
 * answers and the pictures) and its boards are the ones the clips currently ask for (a load that
 * is still running is waited for, and one is made for a board not loaded yet). What the website has
 * not given after `waitMs` counts as failed: an expired answer is taken in its place, or none.
 * `'loading'` when the play's own data is not there long after that, so that no job is made of
 * less than the preview shows. Nothing without a feed (a play the website is not asked of).
 * `'closed'` when the playback was closed or replaced meanwhile: no job is made of a playback no
 * longer shown.
 */
export async function previewOnline(
  ask: Ask,
  feed: Pick<
    WidgetFeed,
    | 'waitsFor'
    | 'current'
    | 'exportedBoards'
    | 'topPlays'
    | 'askAgain'
    | 'isWanting'
    | 'hurry'
    | 'inTime'
  > | null,
  timeline: Readonly<EditTimeline>,
  {
    waiting,
    open,
    boards,
    judge,
    waitMs = ONLINE_WAIT_MS,
    restMs = REST_WAIT_MS,
    askAgain = false,
    play,
  }: PreviewWait,
): Promise<ExportOnline | 'loading' | 'closed'> {
  if (feed === null) {
    const online = await jobOnline(ask, null, async () => null, [], timeline);
    return open() ? online : 'closed';
  }
  // The sources not in yet, or a leaderboard to load for the layout: the wait can take a while.
  let told = false;
  const tell = (): void => {
    if (!told) waiting();
    told = true;
  };
  const boardsNow = (): readonly Readonly<BoardQuery>[] =>
    typeof boards === 'function' ? boards() : boards;
  const load = async () => {
    if (askAgain) {
      if (feed.waitsFor([]) || feed.isWanting) tell();
      await feed.askAgain();
    }
    if (judge !== undefined) {
      if (feed.waitsFor([])) tell();
      await judge();
    }
    const queries = boardsNow();
    if (feed.waitsFor(queries)) tell();
    const parts = await feed.current(queries).catch((error: unknown) => {
      // Not exported from the boards of other filters: the video would not show what was chosen.
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`The leaderboard could not be loaded for its filter: ${reason}`, {
        cause: error,
      });
    });
    return { parts, queries };
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let patient = (): void => {};
  const late = new Promise<'loading'>((resolve) => {
    timer = setTimeout(() => {
      patient = feed.hurry();
      timer = setTimeout(() => resolve('loading'), restMs);
    }, waitMs);
  });
  try {
    const loading = load();
    // A load that outlasts the wait is not waited for: what it fails with is not a failure of the job.
    loading.catch(() => {});
    const loaded = await Promise.race([loading, late]);
    if (!open()) return 'closed';
    if (loaded === 'loading') return loaded;
    const { parts, queries } = loaded;
    const online = await jobOnline(
      (channel, request) => feed.inTime(ask(channel, request)),
      parts,
      () => feed.topPlays(),
      feed.exportedBoards(queries),
      timeline,
      play?.() ?? null,
    );
    return open() ? online : 'closed';
  } finally {
    clearTimeout(timer);
    patient();
  }
}
