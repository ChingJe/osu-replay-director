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
  UnsetScoresFrom,
} from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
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

export interface WebsiteStatusConfig {
  /** The playback's now; null without one. */
  feed(): Readonly<WidgetFeed> | null;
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
    const opened = this.config.feed()?.apiIs(state) ?? false;
    if ((again || opened) && isApiUsable(state)) this.retry();
    this.changed();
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
    const stops = [
      feed.onReadsChange(told),
      feed.onAskingChange(told),
      feed.onBoardsChange(told),
      feed.onPicturesHad(told),
    ];
    this.unfollow = () => {
      for (const stop of stops) stop();
    };
    // Not from within the drawing that noticed the new feed.
    queueMicrotask(() => {
      if (this.state !== null && this.followed === feed && feed.apiIs(this.state)) this.retry();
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
    const feed = this.config.feed();
    if (feed === null || this.asking) return;
    this.asking = true;
    this.changed();
    void feed
      .askAgain()
      .catch((error: unknown) => console.warn('The website could not be asked again:', error))
      .finally(() => {
        this.asking = false;
        this.changed();
      });
  }

  play(): WebsitePlay {
    const feed = this.config.feed();
    const name = this.config.playerName();
    return {
      state: this.state,
      player: name === null || name === 'Auto' ? 'auto' : name.trim() === '' ? 'nobody' : 'named',
      reads: feed?.reads ?? null,
      boardReads: (query: Readonly<BoardQuery>) => feed?.pool?.readsOf(query) ?? [],
    };
  }

  hint(sections: readonly SectionNeeds[]): WebsiteHint | null {
    return websiteHint(sections, this.play(), this.config.hidesUnset());
  }

  videoNeeds(timeline: Readonly<Pick<EditTimeline, 'video'>>): WebsiteNeeds {
    return videoNeeds(currentStyles(), timeline, {
      page: this.config.feed()?.sources?.playText?.beatmap_url ?? null,
      drawsPlace: this.config.drawsPlace(),
      unsetScoresFrom: this.unsetScoresFrom,
    });
  }

  /** A project that keeps its data has no mark. */
  badge(timeline: Readonly<Pick<EditTimeline, 'video'>>): WebsiteBadge | null {
    if (this.config.feed()?.website?.kept !== undefined) return null;
    const badge = websiteBadge(this.videoNeeds(timeline), this.play(), Date.now());
    return this.config.hidesUnset() && badge?.kind === 'setup' ? null : badge;
  }

  dispose(): void {
    this.stop();
    this.unfollow();
    this.listeners.clear();
  }
}
