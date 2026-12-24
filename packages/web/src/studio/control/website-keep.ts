/**
 * `Keep as it is` and `Update now` of the project's website data, and what the play asks for
 * afterwards, which is added to what is kept.
 */

import { MAX_PICTURES_PER_REQUEST, readKeptWebsite } from '@ord/core';
import type { KeptWebsite } from '@ord/core';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import { isApiUsable } from '../../playback/api-usable.ts';
import {
  collectKept,
  mergeKept,
  newSince,
  unkeptUrls,
  withPictures,
} from '../../playback/kept-collect.ts';
import type { BoardQuestion, Taken } from '../../playback/kept-collect.ts';
import { isGrownFrom, keptPictures } from '../../playback/kept-website.ts';
import { askOnlineParts, loadTopPlays, onlineReads } from '../../playback/online-play.ts';
import { PlayWebsite, valueIn } from '../../playback/play-website.ts';
import type { WebsiteRead } from '../../playback/play-website.ts';
import type { WidgetFeed } from '../../playback/widget-sources.ts';
import { LaterEdit, mayApply } from '../../project/later-edit.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { whyUnanswered } from '../../project/website-hint.ts';
import type { WebsiteStatus } from '../../project/website-status.ts';

/** What a warning names when another version was opened before the data could be put in. */
const WHAT = 'The website data';

/**
 * How many boards `Update now` asks for at once: the preview's and the library's own requests
 * wait behind no more than these.
 */
const BOARDS_AT_ONCE = 4;

type Missing = Extract<WebsiteRead<unknown>, { state: 'missing' }>;

const missingIn = (reads: readonly (WebsiteRead<unknown> | null)[]): Missing | undefined =>
  reads.find((read): read is Missing => read?.state === 'missing');

/**
 * Asks for each of `questions`, a few at a time, until one is not answered (which `failing` is
 * told, once) or `over`.
 */
async function askBoards(
  website: PlayWebsite,
  questions: readonly BoardQuestion[],
  over: () => boolean,
  failing: () => void,
): Promise<Missing | undefined> {
  let next = 0;
  let failed: Missing | undefined;
  const reader = async (): Promise<void> => {
    while (next < questions.length && failed === undefined && !over()) {
      const read = await website.have('osuApi.leaderboard', questions[next++]!);
      const missing = missingIn([read]);
      if (missing === undefined || failed !== undefined) continue;
      failed = missing;
      failing();
    }
  };
  await Promise.all(Array.from({ length: BOARDS_AT_ONCE }, reader));
  return failed;
}

export interface WebsiteKeepConfig {
  readonly state: StudioState;
  /** The playback's now; null without one. */
  feed(): Readonly<WidgetFeed> | null;
  readonly status: WebsiteStatus;
  toast(message: string, kind?: ToastKind): void;
}

type Questions = NonNullable<WidgetFeed['questions']>;

export class WebsiteKeep {
  private readonly config: WebsiteKeepConfig;
  private work: 'keeping' | 'updating' | null = null;
  private growing = false;
  /** Pictures the play had that could not be copied: they are not asked for again. */
  private readonly uncopied = new Set<string>();
  private seen: KeptWebsite | undefined;
  /** Takes back the reads of the update under way. */
  private giveUp: (() => void) | null = null;
  private readonly stops: (() => void)[];
  private readonly listeners = new Set<() => void>();

  constructor(config: WebsiteKeepConfig) {
    this.config = config;
    this.seen = config.state.committed.website;
    this.stops = [
      config.state.subscribe((change) => {
        if (change === 'project') this.projectChanged();
      }),
      config.status.subscribe(() => void this.grow()),
    ];
  }

  /** Whether the project keeps its website data. */
  get on(): boolean {
    return this.config.state.committed.website !== undefined;
  }

  get busy(): 'keeping' | 'updating' | null {
    return this.work;
  }

  /** Whether the play's data is still coming, or a newer one of it. */
  get loading(): boolean {
    const feed = this.config.feed();
    if (feed === null) return false;
    return !feed.isSettled || feed.isAsking || (feed.reads?.boards.includes(null) ?? false);
  }

  private reads(): (WebsiteRead<unknown> | null)[] {
    const reads = this.config.feed()?.reads;
    if (reads == null) return [];
    return [reads.beatmap, reads.player, reads.topPlays, ...reads.boards];
  }

  /** Whether the website has told anything of the play that could be kept. */
  get available(): boolean {
    return this.reads().some((read) => read !== null && read.state !== 'missing');
  }

  /** When the oldest of the data in use was had; null without any. */
  get dataOf(): number | null {
    const dates = this.reads().flatMap((read) =>
      read !== null && 'fetchedAt' in read ? [read.fetchedAt] : [],
    );
    return dates.length === 0 ? null : Math.min(...dates);
  }

  /** Whether the website can be asked for newer data. */
  get connected(): boolean {
    const { state } = this.config.status.play();
    return state !== null && isApiUsable(state);
  }

  /** What a panel shows of this, as one text: it is drawn again when that changes. */
  get face(): string {
    return [this.on, this.busy, this.loading, this.available, this.dataOf, this.connected].join();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private projectChanged(): void {
    const before = this.seen;
    const now = this.config.state.committed.website;
    if (before === now) return;
    this.seen = now;
    this.changed();
    // What is only added was drawn from the website's own answers already.
    if (isGrownFrom(before, now)) return;
    void this.config
      .feed()
      ?.keptChanged()
      .catch((error: unknown) => console.warn('The kept website data is not shown:', error));
  }

  setKeep(on: boolean): void {
    if (on) void this.run('keeping', () => this.keep());
    else if (this.on) this.config.state.commit({ website: undefined }, 'Follow the website');
  }

  update(): void {
    if (this.on && this.connected) void this.run('updating', () => this.updateNow());
  }

  private async run(work: 'keeping' | 'updating', task: () => Promise<void>): Promise<void> {
    if (this.work !== null) return;
    this.work = work;
    this.changed();
    try {
      await task();
    } catch (error) {
      if (!this.config.state.closed) this.config.toast(describeError(error), 'error');
    } finally {
      this.work = null;
      this.changed();
      void this.grow();
    }
  }

  private collect(
    website: PlayWebsite,
    { play, pool, queries }: Questions,
    taken: Taken,
  ): KeptWebsite {
    // Of the difficulty as the data taken names it: until the play is drawn from newly kept data,
    // its pool has the one before.
    const beatmap = valueIn(onlineReads(website, play).beatmap);
    const boards = queries.flatMap((query) => pool.questionsOf(query, beatmap));
    return collectKept(website, play, boards, taken);
  }

  private pictured(kept: KeptWebsite, before?: KeptWebsite): Promise<KeptWebsite> {
    const keep = (urls: string[]) => call('projects.keepPictures', { urls });
    return withPictures(kept, keep, MAX_PICTURES_PER_REQUEST, before);
  }

  private async keep(): Promise<void> {
    const { state, status, toast } = this.config;
    const feed = this.config.feed();
    if (feed === null || this.on) return;
    const work = new LaterEdit(state);
    if (status.videoNeeds(state.committed.timeline).topPlays) await feed.topPlays();
    // Last, so that nothing is waited for between this and what is collected.
    await feed.renew();
    const { website, questions } = feed;
    if (website === null || questions === null) return;
    const kept = await this.pictured(this.collect(website, questions, 'any'));
    if (!(await mayApply(work, WHAT, toast)) || this.on) return;
    // What cannot be read back is not stored.
    if (readKeptWebsite(kept) === null) {
      toast('The website data could not be kept.', 'warning');
      return;
    }
    state.commit({ website: kept }, 'Keep website data');
  }

  /** Everything kept and every board now in use is asked anew: all of it is replaced, or nothing. */
  private async updateNow(): Promise<void> {
    const { state, status, toast } = this.config;
    const before = state.committed.website;
    const questions = this.config.feed()?.questions;
    if (before === undefined || questions == null) return;
    const work = new LaterEdit(state);
    const { play, pool, queries } = questions;
    const group = `update-${crypto.randomUUID()}`;
    const asked = new PlayWebsite(window.ord!);
    asked.refreshing(group);
    const drop = (): void => {
      call('osuApi.dropReads', { group }).catch((error: unknown) => console.warn(error));
    };
    // Nothing waits for the answers: another version, the data given up or changed, no studio.
    let givenUp = false;
    const over = (): boolean => givenUp;
    const giveUp = (): void => {
      givenUp = true;
      drop();
    };
    this.giveUp = giveUp;
    const stop = state.subscribe(() => {
      if (givenUp) return;
      if (work.status !== 'here' || !isGrownFrom(before, state.committed.website)) giveUp();
    });
    let failed: Missing | undefined;
    let boards = pool;
    const missingPart = () => missingIn(Object.values(onlineReads(asked, play)));
    try {
      // Nothing more is asked after a part that was not answered.
      const parts = await askOnlineParts(asked, play);
      failed = missingPart();
      const needsTopPlays = status.videoNeeds(state.committed.timeline).topPlays;
      if (!over() && failed === undefined && (before.topPlays !== undefined || needsTopPlays)) {
        await loadTopPlays(asked, parts.player);
        failed = missingPart();
      }
      boards = pool.anew(parts.beatmap, asked);
      const wanted = queries.flatMap((query) => boards.questionsOf(query));
      // Those still waiting in the queue are taken back at once, however long they would wait.
      failed ??= await askBoards(asked, wanted, over, drop);
    } finally {
      stop();
      this.giveUp = null;
      // The reads still waiting are of no use after a failure.
      drop();
    }
    if (givenUp) {
      // Another version is told of; data given up or a studio left needs no word.
      await mayApply(work, WHAT, toast);
      return;
    }
    if (failed !== undefined) {
      if (!state.closed) {
        const why = failed.said ?? whyUnanswered(failed.reason);
        toast(`The website data was not updated: ${why}`, 'warning');
      }
      return;
    }
    const collected = this.collect(asked, { play, pool: boards, queries }, 'fresh');
    const updated = await this.pictured(collected, before);
    if (!(await mayApply(work, WHAT, toast))) return;
    // Given up, or another one than was asked about: these answers are not put into it.
    if (!isGrownFrom(before, state.committed.website)) return;
    if (readKeptWebsite(updated) === null) {
      toast(
        'The website data was not updated: The osu! website gave an unexpected answer.',
        'warning',
      );
      return;
    }
    state.commit({ website: updated }, 'Update website data');
    toast('Website data updated.', 'success');
  }

  /**
   * Adds what the play has been told and has drawn since to every step of the history that keeps
   * data: this is no step of its own, and no undo takes it away.
   */
  private async grow(): Promise<void> {
    const { state } = this.config;
    const feed = this.config.feed();
    const kept = state.committed.website;
    if (this.work !== null || this.growing || state.closed || kept === undefined) return;
    if (feed === null || feed.website === null || feed.questions === null) return;
    // An expired answer is shown with its line and asked again, and is kept by `Keep` alone.
    const more = mergeKept(kept, this.collect(feed.website, feed.questions, 'fresh'));
    const ofNew = new Set(unkeptUrls(newSince(kept, more)));
    const wanted = (url: string): boolean =>
      ofNew.has(url) || (feed.hadPictures.has(url) && !this.uncopied.has(url));
    if (more === kept && !unkeptUrls(kept).some(wanted)) return;
    this.growing = true;
    const work = new LaterEdit(state);
    try {
      const drawn: string[] = [];
      const keep = (urls: string[]) => {
        drawn.push(...urls.filter((url) => feed.hadPictures.has(url)));
        return call('projects.keepPictures', { urls });
      };
      const grown = await withPictures(more, keep, MAX_PICTURES_PER_REQUEST, undefined, wanted);
      if (work.status !== 'here') return;
      // Updated or undone meanwhile: what is new is told of the data kept then.
      if (state.committed.website === kept) {
        const added = newSince(kept, grown);
        if (readKeptWebsite(added) === null) {
          console.warn('What the website told since cannot be read back and is not kept.');
          return;
        }
        this.addToSteps(added);
        const copied = keptPictures(state.committed.website!);
        for (const url of drawn) if (!copied.has(url)) this.uncopied.add(url);
      }
    } catch (error) {
      console.warn('The website data could not be added to what is kept:', error);
      return;
    } finally {
      this.growing = false;
    }
    // What came while the pictures were copied.
    await this.grow();
  }

  private addToSteps(added: KeptWebsite): void {
    const made = new Map<KeptWebsite, KeptWebsite>();
    this.config.state.rewrite((project) => {
      const { website } = project;
      if (website === undefined) return project;
      const next = made.get(website) ?? mergeKept(website, added);
      made.set(website, next);
      return next === website ? project : { ...project, website: next };
    });
  }

  dispose(): void {
    this.giveUp?.();
    for (const stop of this.stops) stop();
    this.listeners.clear();
  }
}
