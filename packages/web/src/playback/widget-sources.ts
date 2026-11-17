/**
 * Loads what the information widgets need about a play (`WidgetSources`): the pp of the play
 * (`pp.difficulty` and `pp.play` with `scoreSnapshots` of one run of the whole play), the
 * beatmap's tempo, and what the osu! website tells of the play (`online-play.ts`: the beatmap's
 * page and leaderboard, the player's profile, their pictures). Every part is optional: one that
 * fails or is unavailable (no helper, no API, offline) stays null (no pictures: empty) and the
 * playback goes on.
 *
 * The player asks the website when a playback is loaded (`feedWidgets`): the widgets show as
 * soon as the website's answers are in, with the players' initials, and the pictures replace
 * the initials as they arrive. The export draws from what its job kept of the website's answers
 * (`ExportJob.online`), so that both show the same and the export asks the website nothing.
 */

import {
  beatmapBpm,
  clockRate,
  fixedPlayTokens,
  isMd5Hex,
  lastObjectEnd,
  modsToken,
  scoreSnapshots,
  widgetFrameAt,
} from '@ord/core';
import type {
  AppliedMod,
  AvatarRef,
  Beatmap,
  GameEvent,
  LeaderboardOrder,
  LiveValues,
  OrdBridge,
  OsuBeatmap,
  ProcessedBeatmap,
  Replay,
  RuleSet,
  RulesClient,
  TextValues,
  VideoLayout,
  WidgetSources,
} from '@ord/core';
import { call } from '../ipc.ts';
import { apiCacheGeneration } from './api-cache.ts';
import { askOnlineParts, askThrough, leaderboardSource, loadAvatars } from './online-play.ts';
import type { Ask, OnlineParts } from './online-play.ts';
import { skinName } from '../library/skin-name.ts';
import type { HudState } from '../render/types.ts';
import type { PlayData, PlayTarget } from './load.ts';
import { failTime, markedFailTime } from './timeline-markers.ts';

/** Most snapshots `pp.play` takes in one request. */
const MAX_SNAPSHOTS = 100_000;

export interface WidgetSourceInput {
  bridge: Pick<OrdBridge, 'invoke'>;
  /** The difficulty in the library (for the pp channels). */
  beatmapKey: { setId: string; md5: string };
  parsed: Beatmap;
  beatmap: ProcessedBeatmap;
  client: RulesClient;
  mods: readonly AppliedMod[];
  clockRate: number;
  introStart: number;
  /** Every event of one run of the whole play (`recordPlay(...).events`). */
  events: readonly GameEvent[];
  /** The replay's player name; "Auto" for Auto (no online lookup then). */
  playerName: string;
  /**
   * When the play was played, ms since 1970 (a replay's own date; Auto's, when its playback was
   * loaded: `PlaybackSetup.playedAt`): the `{date}` of the text the user adds. Null when not
   * known.
   */
  playedAt: number | null;
  /**
   * The zone that date is written in, minutes ahead of UTC (an export job's `utcOffset`); null:
   * this computer's.
   */
  utcOffset: number | null;
  /** The name of the skin the video is drawn with (the `{skin}` token). */
  skinName: string;
  failTime: number | null;
  /**
   * What the website tells of the play (`askOnlineParts`, or an export job's `online`), which
   * may still be coming: the pp are asked for meanwhile.
   */
  online: OnlineParts | Promise<OnlineParts>;
  /**
   * Whether to ask the pp calculator (`pp.difficulty`, `pp.play`); when false the pp, stars and
   * strains stay null. True when absent.
   */
  performance?: boolean;
  /** How the leaderboard ranks the play (`leaderboardOrder`); by pp when absent. */
  leaderboardOrder?: LeaderboardOrder;
}

/**
 * How the layout's leaderboard ranks the play: the `order` option of the first leaderboard that
 * shows in the gameplay, else of the first that shows in another scene (the results); by pp
 * without one. The widgets share one leaderboard, so leaderboards that disagree are drawn in the
 * first one's order, with a warning.
 */
export function leaderboardOrder(layout: Readonly<VideoLayout>): LeaderboardOrder {
  const shown = layout.elements.filter(
    (element) => element.type === 'leaderboard' && element.visible,
  );
  const inGameplay = (element: (typeof shown)[number]): boolean =>
    element.scenes.includes('gameplay');
  const orders = [
    ...shown.filter(inGameplay),
    ...shown.filter((element) => !inGameplay(element)),
  ].map((element) => (element.options.order === 'score' ? 'score' : 'pp'));
  const [order = 'pp'] = orders;
  if (orders.some((other) => other !== order)) {
    console.warn(`The leaderboards are sorted differently; all are sorted by ${order}.`);
  }
  return order;
}

export async function loadWidgetSources(input: WidgetSourceInput): Promise<WidgetSources> {
  const { beatmap } = input;
  const ask = askThrough(input.bridge);
  const mods = [...input.mods];
  const key = { setId: input.beatmapKey.setId, md5: input.beatmapKey.md5 };
  // Without the difficulty's MD5 nothing can be asked about it.
  const known = isMd5Hex(key.md5);
  const calculate = known && input.performance !== false;
  const snapshots = calculate ? scoreSnapshots(input.events, beatmap, input.client, mods) : [];
  const [difficulty, performance, online] = await Promise.all([
    calculate ? ask('pp.difficulty', { beatmap: key, mods }) : Promise.resolve(null),
    calculate && snapshots.length <= MAX_SNAPSHOTS
      ? ask('pp.play', { beatmap: key, mods, snapshots })
      : Promise.resolve(null),
    input.online,
  ]);
  const objects = beatmap.hitObjects;
  return {
    client: input.client,
    mods,
    clockRate: input.clockRate,
    firstObjectTime: objects[0]?.time ?? 0,
    lastObjectEnd: lastObjectEnd(objects),
    introStart: input.introStart,
    // The file's times, moved as the beatmap's objects are (old formats are 24 ms late).
    bpm: beatmapBpm(input.parsed.timingPoints).map(({ time, value }) => ({
      time: time + beatmap.timeOffset,
      value,
    })),
    difficulty,
    performance,
    leaderboard: leaderboardSource(online.leaderboard, input.leaderboardOrder ?? 'pp'),
    player: online.player,
    playerName: input.playerName,
    avatars: online.avatars.map((avatar) => ({ ...avatar })),
    // The page of the beatmap when the `.osu` does not say: the website's.
    playText: playText(input, online.beatmap),
    failTime: input.failTime,
    markedFailTime: markedFailTime(input.events),
  };
}

/**
 * The text tokens fixed for the play: the beatmap's metadata, the player, the mods, the date, the
 * skin and the beatmap's page (by its `.osu`'s ids, else by `online`, the website's beatmap).
 */
function playText(
  input: Pick<
    WidgetSourceInput,
    'parsed' | 'playerName' | 'mods' | 'playedAt' | 'utcOffset' | 'skinName'
  >,
  online: OsuBeatmap | null,
): TextValues {
  const { metadata } = input.parsed;
  return {
    player: input.playerName,
    artist: metadata.artist,
    title: metadata.title,
    diff: metadata.version,
    mapper: metadata.creator,
    mods: modsToken(input.mods),
    ...fixedPlayTokens({
      playedAt: input.playedAt,
      utcOffset: input.utcOffset,
      skin: input.skinName,
      ids: metadata,
      online,
    }),
  };
}

/**
 * Where a playback's session finds the widget sources (null until `loadWidgetSources` has
 * answered: the widgets show nothing until then) and what the website told of the play, which
 * an export job keeps. The pictures come last: the sources are given again with them.
 */
export class WidgetFeed {
  sources: WidgetSources | null = null;
  /** What the website told of the play; null until it has answered. */
  online: OnlineParts | null = null;
  /** Resolves once the website's answers and the pictures are in, or could not be had. */
  readonly settled: Promise<void>;
  private done = false;
  private finish = () => {};
  private ask: Ask | null = null;
  /** The API cache the pictures were downloaded into (`apiCacheGeneration`). */
  private generation = apiCacheGeneration();
  /** The pictures being downloaded again for `generation`, which callers meanwhile wait for. */
  private refresh: { generation: number; pending: Promise<void> } | null = null;

  constructor() {
    this.settled = new Promise((resolve) => {
      this.finish = resolve;
    });
  }

  /** Whether {@link settled} has resolved. */
  get isSettled(): boolean {
    return this.done;
  }

  /**
   * What the website told of the play, once settled, with the pictures as they are kept now:
   * downloaded again when the API cache was cleared since (which deleted them), so that a job
   * made of it names pictures that are there.
   */
  async current(): Promise<OnlineParts | null> {
    await this.settled;
    const generation = apiCacheGeneration();
    if (this.online !== null && this.ask !== null && generation !== this.generation) {
      // One download for every caller meanwhile: each gets the pictures as downloaded again.
      if (this.refresh?.generation !== generation) {
        const ask = this.ask;
        const online = this.online;
        const pending = loadAvatars(ask, online).then(
          (avatars) => {
            if (this.refresh !== refresh) return;
            this.generation = generation;
            this.refresh = null;
            this.showAvatars(avatars);
          },
          // Not had: the next caller asks again (an export draws the initials of what is lost).
          () => {
            if (this.refresh === refresh) this.refresh = null;
          },
        );
        const refresh = { generation, pending };
        this.refresh = refresh;
      }
      await this.refresh!.pending;
    }
    return this.online;
  }

  /** The website's answers are in: the widgets show them (with initials until the pictures). */
  show(sources: WidgetSources, online: OnlineParts, ask: Ask): void {
    this.sources = sources;
    this.online = online;
    this.ask = ask;
  }

  /** The pictures are in: the widgets draw them. */
  showAvatars(avatars: AvatarRef[]): void {
    // None before and none now: nothing to draw again.
    if (avatars.length === 0 && (this.online?.avatars.length ?? 0) === 0) return;
    if (this.online !== null) this.online = { ...this.online, avatars };
    if (this.sources !== null) this.sources = { ...this.sources, avatars };
  }

  settle(): void {
    this.done = true;
    this.finish();
  }
}

/**
 * Sets the information widgets' part of `hud` to the values at beatmap time `time` (`live` is
 * the engine's), or to null while the sources are not loaded.
 */
export function applyWidgetFrame(
  feed: Readonly<Pick<WidgetFeed, 'sources'>> | undefined,
  live: LiveValues,
  time: number,
  hud: Pick<HudState, 'widgets' | 'widgetSources'>,
): void {
  const sources = feed?.sources ?? null;
  hud.widgetSources = sources;
  hud.widgets = sources === null ? null : widgetFrameAt(sources, live, time);
}

/** What `feedWidgets` needs to know about the playback. */
export interface WidgetPlay {
  readonly data: PlayData;
  readonly rules: RuleSet;
  readonly target: PlayTarget;
  readonly replay: Replay | null;
  readonly startTime: number;
  /** When the play was played (`PlaybackSetup.playedAt`). */
  readonly playedAt: number;
  /** How the leaderboard ranks the play (`leaderboardOrder`); by pp when absent. */
  readonly leaderboardOrder?: LeaderboardOrder;
}

/**
 * Loads the information widgets' sources of the player's play (`events`: one run of the whole
 * play) into `feed`, in the background: the widgets show nothing until the pp and the website's
 * answers are there, then what could be loaded, and the players' pictures once downloaded. A
 * difficulty the library does not list (no MD5) gets no pp and no online data.
 */
export function feedWidgets(
  feed: WidgetFeed,
  events: readonly GameEvent[],
  play: WidgetPlay,
): void {
  if (!window.ord) {
    feed.settle();
    return;
  }
  const ask = askThrough(window.ord);
  const { data, rules, replay } = play;
  void (async () => {
    const [md5, online, skin] = await Promise.all([
      replay?.beatmapMd5 ?? difficultyMd5(play.target),
      call('osuApi.status', {}).then(
        (status) => status.state === 'connected',
        () => false,
      ),
      skinName(play.target.skinId),
    ]);
    const playerName = replay === null ? 'Auto' : (replay.playerName ?? '');
    const parts = askOnlineParts(ask, { md5: md5 ?? '', playerName, online });
    const sources = await loadWidgetSources({
      bridge: window.ord!,
      beatmapKey: { setId: play.target.setId, md5: md5 ?? '' },
      parsed: data.parsed,
      beatmap: data.beatmap,
      client: rules.client,
      mods: rules.mods,
      clockRate: clockRate(rules.mods),
      introStart: play.startTime,
      events,
      playerName,
      playedAt: play.playedAt,
      utcOffset: null,
      skinName: skin,
      failTime: failTime(events),
      online: parts,
      leaderboardOrder: play.leaderboardOrder ?? 'pp',
    });
    const known = await parts;
    feed.show(sources, known, ask);
    // The pictures after: the widgets draw the players' initials until then.
    feed.showAvatars(await loadAvatars(ask, known));
  })()
    .catch((error: unknown) => {
      console.error('The widgets cannot be loaded:', error);
    })
    .finally(() => feed.settle());
}

/** The MD5 of the difficulty `target` plays, from the library; null when it is not listed. */
export async function difficultyMd5(target: PlayTarget): Promise<string | null> {
  try {
    const sets = await call('library.listBeatmapSets', {});
    const set = sets.find((candidate) => candidate.id === target.setId);
    const name = target.filename.toLowerCase();
    return set?.difficulties.find((d) => d.filename.toLowerCase() === name)?.md5 ?? null;
  } catch {
    return null;
  }
}
