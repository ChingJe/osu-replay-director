/**
 * The detail panel's "Online leaderboard" tab: the selected difficulty's global top scores from
 * the osu! website (`osuApi.beatmap` by its MD5, then `osuApi.leaderboard`), best first, each
 * with a button that downloads its replay into the library (`osuApi.downloadReplay`) and, once
 * the library has it, plays it. A score whose replay the website does not keep has the button
 * turned off. Without the API, and while it loads, when the difficulty is not on the website,
 * has no leaderboard (not ranked) or the request failed, the tab says so instead.
 *
 * What was fetched is kept for as long as the library screen stays, so that going back to a
 * difficulty shows its leaderboard at once; Retry asks again.
 */

import type { ImportResult, OsuBeatmap, OsuLeaderboard, OsuRankStatus, OsuScore } from '@ord/core';
import { el } from '../dom.ts';
import { IpcCallError, call } from '../library/ipc.ts';
import type { IndexedDifficulty, IndexedReplay } from '../library/library-index.ts';
import { helpButton } from '../ui/help.ts';
import { icon } from '../ui/icons.ts';
import { showToast } from '../ui/toast.ts';
import { apiSetupNote } from './api-access.ts';
import type { ApiAccess } from './api-access.ts';
import { formatAccuracy, formatPp, gradeBadge, modBadges } from './library-parts.ts';
import { describeError } from './messages.ts';
import { formatReplayDate } from './replay-model.ts';

/** How many scores the tab shows. */
export const LEADERBOARD_SIZE = 50;

/** The website's states whose beatmaps have a global leaderboard. */
const WITH_LEADERBOARD: readonly OsuRankStatus[] = ['ranked', 'approved', 'qualified', 'loved'];

/** What the tab knows about one difficulty's leaderboard. */
export type LeaderboardState =
  | { kind: 'loading' }
  | { kind: 'notOnWebsite' }
  | { kind: 'unranked'; beatmap: OsuBeatmap }
  | { kind: 'ready'; beatmap: OsuBeatmap; board: OsuLeaderboard }
  | { kind: 'failed'; error: unknown };

/** Asks the website for the leaderboard of the difficulty with `md5`. */
export async function fetchLeaderboard(md5: string): Promise<LeaderboardState> {
  const beatmap = await call('osuApi.beatmap', { md5 });
  if (beatmap === null) return { kind: 'notOnWebsite' };
  if (!WITH_LEADERBOARD.includes(beatmap.status)) return { kind: 'unranked', beatmap };
  const board = await call('osuApi.leaderboard', {
    beatmapId: beatmap.beatmapId,
    mods: [],
    limit: LEADERBOARD_SIZE,
  });
  return { kind: 'ready', beatmap, board };
}

export interface LeaderboardTabOptions {
  readonly api: ApiAccess;
  /** The library's replay downloaded for the website's score `scoreId`, if it has one. */
  replayOfScore(scoreId: number): IndexedReplay | null;
  /** The library's replay with this id, if listed. */
  replay(id: string): IndexedReplay | null;
  onPlay(difficulty: IndexedDifficulty, replay: IndexedReplay): void;
}

export class LeaderboardTab {
  readonly element: HTMLElement;
  private readonly options: LeaderboardTabOptions;
  /** Each difficulty's leaderboard, by MD5. */
  private readonly states = new Map<string, LeaderboardState>();
  /** The scores whose replay is being downloaded. */
  private readonly downloading = new Set<number>();
  /** The replay each downloaded score was imported as (also when it was already there). */
  private readonly downloaded = new Map<number, string>();
  private difficulty: IndexedDifficulty | null = null;

  constructor(options: LeaderboardTabOptions) {
    this.options = options;
    this.element = el('div', { class: 'leaderboard', attrs: { id: 'online-leaderboard' } });
  }

  /** Shows the leaderboard of `difficulty`, asking the website for it the first time. */
  show(difficulty: IndexedDifficulty): void {
    this.difficulty = difficulty;
    const md5 = difficulty.info.md5;
    if (this.options.api.usable && !this.states.has(md5)) this.load(md5);
    else this.render();
  }

  private load(md5: string): void {
    this.states.set(md5, { kind: 'loading' });
    this.render();
    fetchLeaderboard(md5).then(
      (state) => this.settle(md5, state),
      (error: unknown) => this.settle(md5, { kind: 'failed', error }),
    );
  }

  private settle(md5: string, state: LeaderboardState): void {
    this.states.set(md5, state);
    if (this.difficulty?.info.md5 === md5) this.render();
  }

  private render(): void {
    const difficulty = this.difficulty;
    if (difficulty === null) return;
    const { api } = this.options;
    const state = this.states.get(difficulty.info.md5);
    if (!api.usable) {
      this.element.dataset.state = 'api-missing';
      this.element.replaceChildren(
        apiSetupNote(api.state, 'The online leaderboard shows the top scores of this beatmap.'),
      );
      return;
    }
    this.element.dataset.state = state === undefined ? 'loading' : state.kind;
    this.element.replaceChildren(...this.stateBody(difficulty, state ?? { kind: 'loading' }));
  }

  private stateBody(difficulty: IndexedDifficulty, state: LeaderboardState): HTMLElement[] {
    switch (state.kind) {
      case 'loading':
        return [
          el('div', { class: 'api-note' }, [
            el('span', { class: 'spinner' }),
            el('span', { text: 'Loading the leaderboard from the osu! website…' }),
          ]),
        ];
      case 'notOnWebsite':
        return [
          note(
            'Not on the osu! website',
            'The website has no beatmap with this difficulty’s MD5: it was never uploaded, or the file was changed since.',
          ),
        ];
      case 'unranked':
        return [
          note(
            'No online leaderboard',
            `This beatmap is ${statusText(state.beatmap.status)} on the osu! website; only ranked, approved, qualified and loved beatmaps have a leaderboard.`,
          ),
          websiteLink(state.beatmap),
        ];
      case 'failed':
        return [this.failure(difficulty, state.error)];
      case 'ready':
        return this.board(difficulty, state.beatmap, state.board);
    }
  }

  private failure(difficulty: IndexedDifficulty, error: unknown): HTMLElement {
    const limited = error instanceof IpcCallError && error.code === 'API_RATE_LIMITED';
    const retry = el(
      'button',
      { class: 'btn btn--sm', attrs: { type: 'button', 'data-action': 'leaderboard-retry' } },
      [icon('refresh-cw'), 'Retry'],
    );
    retry.addEventListener('click', () => this.load(difficulty.info.md5));
    const failed = note(
      limited ? 'Too many requests' : 'The leaderboard could not be loaded',
      limited
        ? 'The app sends at most 30 requests a minute to the osu! website. Wait a moment, then retry.'
        : describeError(error),
    );
    failed.dataset.state = limited ? 'rate-limited' : 'failed';
    failed.append(retry);
    return failed;
  }

  private board(
    difficulty: IndexedDifficulty,
    beatmap: OsuBeatmap,
    board: OsuLeaderboard,
  ): HTMLElement[] {
    const foot = el('div', { class: 'leaderboard__foot faint' }, [
      el('span', {
        text: `Top ${board.scores.length} on the osu! website, as of ${formatReplayDate(board.fetchedAt)}`,
      }),
      websiteLink(beatmap),
      helpButton('online-leaderboard'),
    ]);
    if (board.scores.length === 0) {
      return [note('No scores yet', 'Nobody has set a score on this beatmap.'), foot];
    }
    const head = el(
      'div',
      { class: 'replay-row replay-row--head', attrs: { 'aria-hidden': 'true' } },
      [
        el('span'),
        el('span', { text: 'Player' }),
        el('span', { class: 'mods', text: 'Mods' }),
        el('span', { class: 'r', text: 'Acc' }),
        el('span', { class: 'r combo', text: 'Combo' }),
        el('span', { class: 'r', text: 'Miss' }),
        el('span', { class: 'r', text: 'pp' }),
        el('span', { class: 'date', text: 'Date' }),
        el('span'),
      ],
    );
    const rows = board.scores.map((score, index) => this.row(difficulty, score, index + 1));
    return [el('div', { class: 'replay-rows has-pp' }, [head, ...rows]), foot];
  }

  private row(difficulty: IndexedDifficulty, score: OsuScore, place: number): HTMLElement {
    const { statistics } = score;
    return el(
      'div',
      {
        class: 'replay-row',
        attrs: {
          'data-score': String(score.scoreId),
          'data-tip': `${statistics.great} / ${statistics.ok} / ${statistics.meh} / ${statistics.miss}`,
        },
      },
      [
        el('span', {}, [gradeBadge(score.rank)]),
        el('span', { class: 'replay-row__player' }, [
          el('span', { class: 'leaderboard__place', text: `#${place}` }),
          el('span', { class: 'pl', text: score.user.username }),
          score.user.countryCode === null
            ? null
            : el('span', { class: 'leaderboard__country faint', text: score.user.countryCode }),
        ]),
        modBadges(score.mods),
        el('span', { class: 'r', text: formatAccuracy(score.accuracy) }),
        el('span', { class: 'r combo', text: `${score.maxCombo.toLocaleString('en-US')}x` }),
        el('span', {
          class: `r miss${statistics.miss > 0 ? ' bad' : ''}`,
          text: String(statistics.miss),
        }),
        el('span', { class: 'r', text: formatPp(score.pp) }),
        el('span', { class: 'date', text: formatReplayDate(score.endedAt) }),
        el('span', { class: 'replay-row__end' }, [this.action(difficulty, score)]),
      ],
    );
  }

  /** Play once the library has the score's replay; Download before. */
  private action(difficulty: IndexedDifficulty, score: OsuScore): HTMLElement {
    const id = this.downloaded.get(score.scoreId);
    const replay =
      (id === undefined ? null : this.options.replay(id)) ??
      this.options.replayOfScore(score.scoreId);
    if (replay !== null) {
      const play = el(
        'button',
        {
          class: 'btn btn--sm',
          attrs: { type: 'button', 'data-action': 'play-score', 'data-tip': 'Play this replay' },
        },
        [icon('play', 'solid'), 'Play'],
      );
      play.addEventListener('click', () => this.options.onPlay(difficulty, replay));
      return play;
    }
    const busy = this.downloading.has(score.scoreId);
    const download = el(
      'button',
      {
        class: 'btn btn--sm',
        attrs: {
          type: 'button',
          'data-action': 'download-score',
          'data-tip': score.hasReplay
            ? 'Download the replay into the library'
            : 'The osu! website keeps no replay of this score',
        },
      },
      busy ? [el('span', { class: 'spinner' }), 'Downloading…'] : [icon('download'), 'Replay'],
    );
    download.disabled = busy || !score.hasReplay;
    download.addEventListener('click', () => this.download(score));
    return download;
  }

  private download(score: OsuScore): void {
    this.downloading.add(score.scoreId);
    this.render();
    call('osuApi.downloadReplay', { score: { kind: 'score', id: score.scoreId } })
      .then((result: ImportResult) => {
        if (!result.ok) throw new IpcCallError(result.error.code, result.error.message);
        this.downloaded.set(score.scoreId, result.id);
        showToast(
          result.change === 'unchanged'
            ? `The replay of ${score.user.username} is already in the library.`
            : `Downloaded the replay of ${score.user.username}.`,
          result.change === 'unchanged' ? 'info' : 'success',
        );
      })
      .catch((error: unknown) => showToast(describeError(error), 'error'))
      .finally(() => {
        this.downloading.delete(score.scoreId);
        this.render();
      });
  }
}

function note(title: string, text: string): HTMLElement {
  return el('div', { class: 'api-note' }, [el('b', { text: title }), el('span', { text })]);
}

/** "graveyarded", "pending"… as a sentence says it. */
export function statusText(status: OsuRankStatus): string {
  switch (status) {
    case 'graveyard':
      return 'graveyarded';
    case 'wip':
      return 'a work in progress';
    default:
      return status;
  }
}

/** The beatmap's page on the osu! website; the link opens in the system's browser. */
export function websiteUrl(beatmap: Pick<OsuBeatmap, 'beatmapId' | 'beatmapsetId'>): string {
  return `https://osu.ppy.sh/beatmapsets/${beatmap.beatmapsetId}#osu/${beatmap.beatmapId}`;
}

export function websiteLink(beatmap: OsuBeatmap): HTMLElement {
  return el(
    'a',
    {
      class: 'btn btn--sm btn--ghost',
      attrs: {
        href: websiteUrl(beatmap),
        target: '_blank',
        rel: 'noreferrer',
        'data-action': 'open-website',
      },
    },
    [icon('external-link'), 'Open on osu!'],
  );
}
