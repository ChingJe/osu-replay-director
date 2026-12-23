/**
 * The detail panel's "Online leaderboard" tab: the selected difficulty's global top scores from
 * the osu! website (`osuApi.beatmap` by its MD5, then `osuApi.leaderboard`), best first, each
 * with a button that downloads its replay into the library (`osuApi.downloadReplay`) and, once
 * the library has it, plays it. A score whose replay the website does not keep has the button
 * turned off. Without the API, and while it loads, when the difficulty is not on the website,
 * has no leaderboard (not ranked) or the request failed, the tab says so instead.
 *
 * What was fetched is kept for as long as the library screen stays, so that going back to a
 * difficulty shows its leaderboard at once; Retry asks again. A leaderboard the app already
 * holds (kept in memory, or in the cache of earlier answers) shows at once and costs no request.
 * Any other is asked for only when "Load leaderboard" is pressed; with the setting "Auto-load
 * leaderboards" on, when the selection has rested on the difficulty (`SETTLE_MS`), so that going
 * through the list with the arrow keys does not spend the API's requests. Nothing is asked for
 * while the tab is not shown. A refusal for too many requests is kept only briefly.
 */

import { LEADERBOARD_SIZE } from '@ord/core';
import type { ImportResult, OsuBeatmap, OsuLeaderboard, OsuRankStatus, OsuScore } from '@ord/core';
import { el } from '../../dom.ts';
import { IpcCallError, call } from '../../ipc.ts';
import type { IndexedDifficulty, IndexedReplay } from '../../library/library-index.ts';
import { helpButton } from '../../help/help-button.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { apiSetupNote } from '../online/api-access.ts';
import type { ApiAccess } from '../online/api-access.ts';
import { formatAccuracyPercent, formatPp, gradeBadge, modBadges } from '../lists/library-parts.ts';
import { describeError } from '../../messages.ts';
import { formatReplayDate } from '../../library/replay-model.ts';
import { formatCount } from '../../text-format.ts';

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
  const { value: beatmap } = await call('osuApi.beatmap', { md5 });
  if (beatmap === null) return { kind: 'notOnWebsite' };
  if (!WITH_LEADERBOARD.includes(beatmap.status)) return { kind: 'unranked', beatmap };
  const { value: board } = await call('osuApi.leaderboard', {
    beatmapId: beatmap.beatmapId,
    mods: [],
    limit: LEADERBOARD_SIZE,
  });
  return { kind: 'ready', beatmap, board };
}

/**
 * What the app already holds of the leaderboard of the difficulty with `md5`, asked of its caches
 * only (no request to the website): null when the answer is not (or no longer) kept. A difficulty
 * the website answered that it does not have is not told apart from one never asked for.
 */
export async function peekLeaderboard(md5: string): Promise<LeaderboardState | null> {
  const beatmap = await call('osuApi.cachedBeatmap', { md5 });
  if (beatmap === null) return null;
  if (!WITH_LEADERBOARD.includes(beatmap.status)) return { kind: 'unranked', beatmap };
  const board = await call('osuApi.cachedLeaderboard', {
    beatmapId: beatmap.beatmapId,
    mods: [],
    limit: LEADERBOARD_SIZE,
  });
  return board === null ? null : { kind: 'ready', beatmap, board };
}

/** How long the selection must rest on a difficulty before its leaderboard is asked for. */
export const SETTLE_MS = 400;
/** How long a refusal for too many requests is shown before the difficulty is asked for again. */
export const RATE_LIMITED_KEEP_MS = 15_000;

/** What `LeaderboardLoads` asks of the outside. */
interface LeaderboardSource {
  /** Asks the website for `md5`'s leaderboard (one or two requests). */
  fetch(md5: string): Promise<LeaderboardState>;
  /** What is already held of it, without a request (`peekLeaderboard`); null for nothing. */
  peek(md5: string): Promise<LeaderboardState | null>;
  /** An answer (or the start of a load) changed a difficulty's state. */
  onSettled(md5: string): void;
}

/**
 * The leaderboards asked for and their answers, by MD5. `select` tells that the selection is on
 * a difficulty with the tab shown: what is held shows at once, and with `auto` the rest is asked
 * for once the selection has rested on it. `reload` asks at once ("Load leaderboard", Retry).
 * `cancel` tells that the tab is no longer shown: nothing waiting is asked for any more.
 */
export class LeaderboardLoads {
  private readonly states = new Map<string, LeaderboardState>();
  /** When each rate-limited refusal stops being kept (ms since 1970). */
  private readonly expires = new Map<string, number>();
  /** The looks at what is held that have not come back yet, by MD5. */
  private readonly looking = new Map<string, Promise<void>>();
  private timer = 0;
  private wanted: string | null = null;
  private readonly source: LeaderboardSource;

  constructor(source: LeaderboardSource) {
    this.source = source;
  }

  /** What is known of `md5`'s leaderboard; undefined before it is asked for. */
  state(md5: string): LeaderboardState | undefined {
    const expires = this.expires.get(md5);
    if (expires !== undefined && Date.now() >= expires) {
      this.expires.delete(md5);
      this.states.delete(md5);
    }
    return this.states.get(md5);
  }

  /** Whether what is held of `md5` is still being looked at (it has no state yet). */
  checking(md5: string): boolean {
    return this.looking.has(md5);
  }

  /** The selection is on `md5` with the tab shown. */
  select(md5: string, auto: boolean): void {
    this.cancel();
    this.wanted = md5;
    if (this.state(md5) !== undefined) return;
    const looked = this.look(md5);
    if (!auto) return;
    this.timer = window.setTimeout(() => {
      void looked.then(() => {
        if (this.wanted === md5 && this.state(md5) === undefined) this.reload(md5);
      });
    }, SETTLE_MS);
  }

  /** The tab is not shown: what is waiting to be asked for is not asked for. */
  cancel(): void {
    window.clearTimeout(this.timer);
    this.wanted = null;
  }

  /** Asks for `md5` now. */
  reload(md5: string): void {
    this.expires.delete(md5);
    this.set(md5, { kind: 'loading' });
    this.source.fetch(md5).then(
      (state) => this.set(md5, state),
      (error: unknown) => {
        if (error instanceof IpcCallError && error.code === 'API_RATE_LIMITED') {
          this.expires.set(md5, Date.now() + RATE_LIMITED_KEEP_MS);
        }
        this.set(md5, { kind: 'failed', error });
      },
    );
  }

  dispose(): void {
    this.cancel();
  }

  /** Looks at what is held of `md5`, taking it as its state if there is anything. */
  private look(md5: string): Promise<void> {
    const running = this.looking.get(md5);
    if (running !== undefined) return running;
    const looked = this.source.peek(md5).then(
      (held) => {
        this.looking.delete(md5);
        // A load started meanwhile (the button) is further on than what was held.
        if (held !== null && this.state(md5) === undefined) this.set(md5, held);
        else this.source.onSettled(md5);
      },
      () => {
        this.looking.delete(md5);
        this.source.onSettled(md5);
      },
    );
    this.looking.set(md5, looked);
    return looked;
  }

  private set(md5: string, state: LeaderboardState): void {
    this.states.set(md5, state);
    this.source.onSettled(md5);
  }
}

export interface LeaderboardTabOptions {
  readonly api: ApiAccess;
  /** The library's replay downloaded for the website's score `scoreId`, if it has one. */
  replayOfScore(scoreId: number): IndexedReplay | null;
  /** The library's replay with this id, if listed. */
  replay(id: string): IndexedReplay | null;
  onPlay(difficulty: IndexedDifficulty, replay: IndexedReplay): void;
  /** Whether leaderboards are loaded without being asked for (`SongSelectPrefs`). */
  autoLoad(): boolean;
  /** Opens the settings where that is chosen. */
  openAutoLoadSetting(): void;
}

export class LeaderboardTab {
  readonly element: HTMLElement;
  private readonly options: LeaderboardTabOptions;
  /** Each difficulty's leaderboard, by MD5. */
  private readonly loads: LeaderboardLoads;
  /** The scores whose replay is being downloaded. */
  private readonly downloading = new Set<number>();
  /** The replay each downloaded score was imported as (also when it was already there). */
  private readonly downloaded = new Map<number, string>();
  private difficulty: IndexedDifficulty | null = null;

  constructor(options: LeaderboardTabOptions) {
    this.options = options;
    this.element = el('div', { class: 'leaderboard', attrs: { id: 'online-leaderboard' } });
    this.loads = new LeaderboardLoads({
      fetch: fetchLeaderboard,
      peek: peekLeaderboard,
      onSettled: (md5) => {
        if (this.difficulty?.info.md5 === md5) this.render();
      },
    });
  }

  /**
   * Shows the leaderboard of `difficulty`: what the app holds of it at once, otherwise the
   * "Load leaderboard" button, or, with the setting on, the website's answer once the selection
   * has rested on it (it shows as loading meanwhile).
   */
  show(difficulty: IndexedDifficulty): void {
    this.difficulty = difficulty;
    if (this.options.api.usable) this.loads.select(difficulty.info.md5, this.options.autoLoad());
    this.render();
  }

  /** The tab is not shown (another tab, or no difficulty): nothing is asked for meanwhile. */
  hide(): void {
    this.loads.cancel();
  }

  dispose(): void {
    this.loads.dispose();
  }

  private render(): void {
    const difficulty = this.difficulty;
    if (difficulty === null) return;
    const { api } = this.options;
    const state = this.loads.state(difficulty.info.md5);
    if (!api.usable) {
      this.element.dataset.state = 'api-missing';
      this.element.replaceChildren(
        apiSetupNote(api.state, 'The online leaderboard shows the top scores of this beatmap.'),
      );
      return;
    }
    if (state === undefined) {
      this.renderUnknown(difficulty);
      return;
    }
    this.element.dataset.state = state.kind;
    this.element.replaceChildren(...this.stateBody(difficulty, state));
  }

  /** A difficulty nothing is known of: being looked at, waiting to be loaded, or to be asked for. */
  private renderUnknown(difficulty: IndexedDifficulty): void {
    const md5 = difficulty.info.md5;
    if (this.options.autoLoad()) {
      this.element.dataset.state = 'loading';
      this.element.replaceChildren(...this.stateBody(difficulty, { kind: 'loading' }));
    } else if (this.loads.checking(md5)) {
      // Held answers show in a moment: no button to flash first.
      this.element.dataset.state = 'checking';
      this.element.replaceChildren();
    } else {
      this.element.dataset.state = 'idle';
      this.element.replaceChildren(this.loadPrompt(md5));
    }
  }

  private loadPrompt(md5: string): HTMLElement {
    const load = el(
      'button',
      {
        class: 'btn btn--sm btn--primary',
        attrs: { type: 'button', 'data-action': 'leaderboard-load' },
      },
      [icon('download'), 'Load leaderboard'],
    );
    load.addEventListener('click', () => this.loads.reload(md5));
    const auto = el(
      'button',
      {
        class: 'btn btn--sm btn--ghost',
        attrs: { type: 'button', 'data-action': 'leaderboard-auto-setting' },
      },
      [icon('settings'), 'Auto-load in Settings'],
    );
    auto.addEventListener('click', () => this.options.openAutoLoadSetting());
    return el('div', { class: 'api-note' }, [
      el('b', { text: 'The leaderboard is not loaded' }),
      el('span', {
        text: 'Loading asks the osu! website for this difficulty’s top scores and uses one or two of the 30 requests a minute the app sends at most.',
      }),
      el('div', { class: 'api-note__actions' }, [load, auto]),
    ]);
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
    retry.addEventListener('click', () => this.loads.reload(difficulty.info.md5));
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
        // The website's accuracies are lazer's (its statistics count slider ticks and ends).
        el('span', { class: 'r', text: formatAccuracyPercent(score.accuracy, 'lazer') }),
        el('span', { class: 'r combo', text: `${formatCount(score.maxCombo)}x` }),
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
