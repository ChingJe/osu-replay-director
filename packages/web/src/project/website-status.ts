/**
 * What the studio knows of the osu! website's data as it changes: the state of the API, what the
 * playback's play was told, and asking it again.
 */

import { WEBSITE_SCORES } from '@ord/core';
import type {
  BoardQuery,
  CardPlaceJudge,
  OsuApiState,
  OsuApiStatus,
  ReplayPlay,
  UnsetScoresFrom,
} from '@ord/core';
import { PerPlay, clipsOfPlay, playField } from '@ord/core/edit';
import type { EditTimeline, OtherPlay, PlayNumber } from '@ord/core/edit';
import { call, onEvent } from '../ipc.ts';
import { isApiUsable } from '../playback/api-usable.ts';
import type { WidgetFeed } from '../playback/widget-sources.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { websiteBadge, websiteHint } from './website-hint.ts';
import type {
  SectionNeeds,
  WebsiteBadge,
  WebsiteHint,
  WebsiteLineActions,
  WebsitePlay,
} from './website-hint.ts';
import { videoNeeds } from './website-needs.ts';
import type { WebsiteNeeds } from './website-needs.ts';

type Clips = Readonly<Pick<EditTimeline, 'video' | 'audio' | 'others' | 'shape'>>;

export interface OtherPlayFeed {
  readonly play: OtherPlay;
  readonly replay: ReplayPlay;
  readonly feed: Readonly<WidgetFeed>;
  readonly playerName: string;
}

/** Those of `loaded` that `timeline` has still: an edit or an undo may ask for another replay, which loads later. */
export const playsInProject = <T extends Pick<OtherPlayFeed, 'play' | 'replay'>>(
  loaded: readonly T[],
  { others = [] }: Readonly<Pick<EditTimeline, 'others'>>,
): T[] =>
  loaded.filter(({ play, replay }) =>
    others.some((other) => other.play === play && other.replay.hash === replay.hash),
  );

export interface WebsiteStatusConfig {
  /** The playback's now; null without one. */
  feed(): Readonly<WidgetFeed> | null;
  /** Those of the project's plays besides the first. */
  others(): readonly OtherPlayFeed[];
  /** The replay's player name; null for Auto. */
  playerName(): string | null;
  /** Whether the project keeps its website data. */
  keeps(): boolean;
  /** Whether a card draws the play's place; undefined while that cannot be told. */
  drawsPlace(): CardPlaceJudge | undefined;
  /** Whether this computer is not to say that the API is not set up. */
  hidesUnset(): boolean;
  openApiSettings(): void;
}

export class WebsiteStatus implements WebsiteLineActions {
  private readonly config: WebsiteStatusConfig;
  private state: OsuApiState | null = null;
  private followed: Readonly<WidgetFeed> | null = null;
  private unfollow = (): void => {};
  private readonly stop: () => void;
  private readonly listeners = new Set<() => void>();
  private asking = false;
  private hidden: boolean;
  version = 0;

  constructor(config: WebsiteStatusConfig) {
    this.config = config;
    this.hidden = config.hidesUnset();
    const take = (status: OsuApiStatus): void => this.take(status.state);
    this.stop = onEvent(window.ord, 'osuApi.changed', take);
    if (window.ord) {
      call('osuApi.status', {}).then(
        // A state told meanwhile is newer than this answer.
        (status) => {
          if (this.state === null) take(status);
        },
        (error: unknown) => console.error(error),
      );
    }
  }

  private take(state: OsuApiState): void {
    const before = this.state;
    if (state === before) return;
    this.state = state;
    // Credentials that are new, or that work again: what could not be had is asked for.
    const again = before !== null && (!isApiUsable(before) || state === 'connected');
    const opened = this.feedsOpenedBy(state);
    if ((again || opened) && isApiUsable(state)) this.retry();
    this.changed();
  }

  /** Of every play of the project, by its number; none without a playback. */
  feedsOfPlays(): [PlayNumber, Readonly<WidgetFeed>][] {
    const feed = this.config.feed();
    if (feed === null) return [];
    return new PerPlay(
      feed,
      this.config.others().map((other) => [other.play, other.feed] as const),
    ).entries();
  }

  private feeds(): Readonly<WidgetFeed>[] {
    return this.feedsOfPlays().map(([, feed]) => feed);
  }

  /** Tells every feed that the API is at `state`; whether one can be asked that could not before. */
  private feedsOpenedBy(state: OsuApiState): boolean {
    return this.feeds()
      .map((feed) => feed.apiIs(state))
      .includes(true);
  }

  /** What a leaderboard nobody chose a source for lists. */
  get unsetScoresFrom(): UnsetScoresFrom {
    const { state } = this;
    const website = this.config.feed()?.website ?? null;
    if (website !== null) return website.unsetScoresFrom;
    return state === null || isApiUsable(state) || this.config.keeps() ? WEBSITE_SCORES : 'local';
  }

  private changed(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Listens to the playback's feed, which is another after a load, and sees the setting changed. */
  follow(): void {
    const hidden = this.config.hidesUnset();
    if (hidden !== this.hidden) {
      this.hidden = hidden;
      queueMicrotask(() => this.changed());
    }
    const feed = this.config.feed();
    if (feed === this.followed) return;
    this.unfollow();
    this.followed = feed;
    if (feed === null) return;
    const told = (): void => this.changed();
    const stops = this.feeds().flatMap((each) => [
      each.onReadsChange(told),
      each.onAskingChange(told),
      each.onBoardsChange(told),
      each.onPicturesHad(told),
    ]);
    this.unfollow = () => {
      for (const stop of stops) stop();
    };
    // Not from within the drawing that noticed the new feed.
    queueMicrotask(() => {
      if (this.state !== null && this.followed === feed && this.feedsOpenedBy(this.state)) {
        this.retry();
      }
      told();
    });
  }

  setUp(): void {
    this.config.openApiSettings();
  }

  get retrying(): boolean {
    return this.asking;
  }

  retry(): void {
    const feeds = this.feeds();
    if (feeds.length === 0 || this.asking) return;
    this.asking = true;
    this.changed();
    void Promise.all(feeds.map((feed) => feed.askAgain()))
      .catch((error: unknown) => console.warn('The website could not be asked again:', error))
      .finally(() => {
        this.asking = false;
        this.changed();
      });
  }

  /** The state of the osu! API; null until the application has said it. */
  get apiState(): OsuApiState | null {
    return this.state;
  }

  plays(): PerPlay<WebsitePlay> {
    return new PerPlay(
      this.playOf(this.config.feed(), this.config.playerName()),
      this.config
        .others()
        .map(({ play, feed, playerName }) => [play, this.playOf(feed, playerName)] as const),
    );
  }

  private playOf(feed: Readonly<WidgetFeed> | null, name: string | null): WebsitePlay {
    return {
      state: this.state,
      player: name === null || name === 'Auto' ? 'auto' : name.trim() === '' ? 'nobody' : 'named',
      reads: feed?.reads ?? null,
      boardReads: (query: Readonly<BoardQuery>) => feed?.pool?.readsOf(query) ?? [],
    };
  }

  hint(sections: readonly SectionNeeds[]): WebsiteHint | null {
    return websiteHint(sections, this.plays(), this.config.hidesUnset());
  }

  /** What the clips of `play` in the video draw. */
  videoNeeds(timeline: Clips, play: PlayNumber): WebsiteNeeds {
    return videoNeeds(currentStyles(), clipsOfPlay(timeline, play), {
      page: this.config.feed()?.sources?.playText?.beatmap_url ?? null,
      drawsPlace: this.config.drawsPlace(),
      unsetScoresFrom: this.unsetScoresFrom,
    });
  }

  /** What the video draws, by the play it is of. */
  videoSections(timeline: Clips): SectionNeeds[] {
    return this.plays()
      .entries()
      .map(([play]) => ({
        section: 'project',
        ...playField(play),
        needs: this.videoNeeds(timeline, play),
      }));
  }

  /** A project that keeps its data has no mark. */
  badge(timeline: Clips): WebsiteBadge | null {
    if (this.config.feed()?.website?.kept !== undefined) return null;
    const plays = this.plays();
    const needs = plays.map((_, play) => this.videoNeeds(timeline, play));
    const badge = websiteBadge(needs, plays, Date.now());
    return this.config.hidesUnset() && badge?.kind === 'setup' ? null : badge;
  }

  dispose(): void {
    this.stop();
    this.unfollow();
    this.listeners.clear();
  }
}
