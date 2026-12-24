/**
 * The one order in which the website's data of a play is looked for, for everything that draws,
 * writes or exports the play; and what became of each question.
 */

import type {
  ApiAnswerKind,
  ApiErrorCode,
  IpcRequest,
  IpcResponse,
  IpcResult,
  KeptWebsite,
  OrdBridge,
  OsuApiState,
  ReadTerms,
  UnsetScoresFrom,
} from '@ord/core';
import { WEBSITE_SCORES, isAnswerCurrent, sameData } from '@ord/core';
import { loadPrefs } from '../prefs/prefs-store.ts';
import { isApiUsable } from './api-usable.ts';
import { keptAnswer } from './kept-website.ts';

export type MissingReason =
  | 'notConfigured'
  | 'keychainUnavailable'
  /** A newer version of the application stored the credentials. */
  | 'newerFile'
  | 'unreachable'
  | 'refused'
  | 'other';

/** What became of a question. `none`: the website said that there is no such thing. */
export type WebsiteRead<T> =
  | { readonly state: 'fresh'; readonly value: T; readonly fetchedAt: number }
  | {
      readonly state: 'expired';
      readonly value: T;
      readonly fetchedAt: number;
      /** Why the website gave no newer one; null: the answer has aged, and nobody refused. */
      readonly reason: MissingReason | null;
    }
  | { readonly state: 'none'; readonly fetchedAt: number }
  | {
      readonly state: 'missing';
      readonly reason: MissingReason;
      /** What was said of a request limit, in words to show. */
      readonly said?: string;
    };

export type ReadChannel =
  'osuApi.beatmap' | 'osuApi.leaderboard' | 'osuApi.user' | 'osuApi.userBest';
/** What is asked on a channel; the terms it is asked on are decided here. */
export type Question<C extends ReadChannel> = IpcRequest<C> & { [T in keyof ReadTerms]?: never };
type ValueOf<C extends ReadChannel> = NonNullable<IpcResponse<C>['value']>;

/** How long a question that got no current answer is not asked again, ms. */
const RETRY_AFTER_MS = 30_000;

/** The states of the API in which nothing is asked. */
const BARRING: ReadonlySet<string> = new Set<MissingReason>([
  'notConfigured',
  'keychainUnavailable',
  'newerFile',
]);

interface Had {
  /** Null: the website said that there is no such thing. */
  readonly value: unknown;
  readonly fetchedAt: number;
  /** Why the website gave no newer one when asked; null when nothing was said of that. */
  readonly why: MissingReason | null;
}

/** What a question was told. Whether it is still current, its date says at each read. */
type Told = Had | Extract<WebsiteRead<unknown>, { state: 'missing' }>;

interface Asked {
  told: Told | null;
  pending: Promise<void> | null;
  /** When it was last asked without getting a current answer, on `now`'s clock. */
  failedAt: number;
  /** In a job: what it had from the play at its start. */
  given?: Told | null;
  /** Looked up again at its next need; `told` is known until then. */
  stale?: boolean;
}

type Listener = (channel: ReadChannel) => void;

function reasonOfCode(code: ApiErrorCode): MissingReason {
  if (code === 'API_NOT_CONFIGURED') return 'notConfigured';
  if (code === 'API_UNREACHABLE') return 'unreachable';
  return code === 'API_UNAUTHORIZED' ? 'refused' : 'other';
}

function reasonOfState(state: OsuApiState): MissingReason | null {
  if (isApiUsable(state)) return null;
  return state === 'keychainUnavailable' || state === 'newerFile' ? state : 'notConfigured';
}

export function valueIn<T>(read: WebsiteRead<T> | null): T | null {
  return read !== null && 'value' in read ? read.value : null;
}

function hasReason(
  read: WebsiteRead<unknown>,
): read is Extract<WebsiteRead<unknown>, { reason: MissingReason | null }> {
  return read.state === 'expired' || read.state === 'missing';
}

/** Whether the website, asked `read`'s question again, could give more. */
export function isWanting(read: WebsiteRead<unknown> | null): boolean {
  return read !== null && hasReason(read) && (read.reason === null || !BARRING.has(read.reason));
}

/** Whether `read` is missing though the osu! API is set up. */
export function isLost(read: WebsiteRead<unknown> | null): boolean {
  return read?.state === 'missing' && !BARRING.has(read.reason);
}

/** The questions asked for one play, each once: whoever asks it again gets the same answer. */
export class PlayWebsite {
  private readonly bridge: Pick<OrdBridge, 'invoke'>;
  private readonly now: () => number;
  private readonly date: () => number;
  private readonly questions = new Map<string, Asked>();
  private readonly listeners = new Set<Listener>();
  private readonly askingListeners = new Set<() => void>();
  /** When its answers are waited for no longer, on `now`'s clock; null: until the website has answered. */
  private until: number | null = null;
  private barred: Promise<MissingReason | null> | null = null;
  /** Whether credentials are stored; null while that is not known. */
  private usable: boolean | null = null;
  /** How often {@link setState} was told a state, which an answer asked for before is older than. */
  private statesTold = 0;
  private source: () => KeptWebsite | undefined = () => undefined;
  private terms: ReadTerms = { allowExpired: true };

  /** `date` is the time of day, ms since 1970, which the answers are dated by. */
  constructor(
    bridge: Pick<OrdBridge, 'invoke'>,
    now: () => number = () => performance.now(),
    date: () => number = () => Date.now(),
  ) {
    this.bridge = bridge;
    this.now = now;
    this.date = date;
  }

  /** What the project keeps comes before the website, which is not asked for any of it. */
  keeping(source: () => KeptWebsite | undefined): void {
    this.source = source;
  }

  /**
   * Every question is asked of the website itself from now on, not answered by what is cached; as
   * a read of `group` (`ReadTerms.group`).
   */
  refreshing(group: string): void {
    this.terms = { refresh: true, group };
  }

  /** The project's kept data; undefined where it follows the website. */
  get kept(): KeptWebsite | undefined {
    return this.source();
  }

  /**
   * What a leaderboard nobody chose a source for lists: the library's replays where nothing of the
   * website can be had.
   */
  get unsetScoresFrom(): UnsetScoresFrom {
    return this.usable === false && this.kept === undefined ? 'local' : WEBSITE_SCORES;
  }

  /** Makes known whether credentials are stored, which {@link unsetScoresFrom} follows. */
  async learnState(): Promise<void> {
    if (this.usable === null) await this.barredNow();
  }

  /** The API is at `state` now. Returns whether it can be asked and could not before. */
  setState(state: OsuApiState): boolean {
    this.statesTold++;
    const before = this.usable;
    const reason = reasonOfState(state);
    this.barred = reason === null ? Promise.resolve(null) : null;
    this.setUsable(reason === null);
    return before === false && reason === null;
  }

  private setUsable(usable: boolean): void {
    const before = this.unsetScoresFrom;
    this.usable = usable;
    if (this.unsetScoresFrom !== before) this.tellBoards();
  }

  private fromKept(channel: ReadChannel, question: object): WebsiteRead<unknown> | null {
    const kept = this.source();
    return kept === undefined ? null : keptAnswer(kept, channel, question);
  }

  /** The kept data changed: what is made of the answers is made again. */
  keptChanged(): void {
    this.tellBoards();
  }

  private tellBoards(): void {
    for (const listener of [...this.listeners]) listener('osuApi.leaderboard');
  }

  private isCurrent(key: string, told: Told): boolean {
    if ('state' in told) return false;
    // An update takes all it was answered, however the clock moves before the last of it.
    if (this.terms.group !== undefined) return true;
    const kind = channelOf(key).slice('osuApi.'.length) as ApiAnswerKind;
    const { value, fetchedAt } = told;
    return isAnswerCurrent(kind, value, fetchedAt, this.date(), loadPrefs().apiRefreshMs);
  }

  /**
   * What is held once `told` has come: the answer in hand only when it is dated later, and not
   * later than now, or when even the cache has none any more. Why there is no newer one is what the
   * last question said.
   */
  private newer(held: Told | null, told: Told): Told {
    if (held === null || 'state' in held) return told;
    if ('state' in told) return held.value === null ? told : { ...held, why: told.reason };
    const stays = held.fetchedAt > told.fetchedAt && held.fetchedAt <= this.date();
    return { ...(stays ? held : told), why: told.why };
  }

  private readOf(key: string, told: Told): WebsiteRead<unknown> {
    if ('state' in told) return told;
    const { value, fetchedAt, why } = told;
    if (value === null) return { state: 'none', fetchedAt };
    return this.isCurrent(key, told)
      ? { state: 'fresh', value, fetchedAt }
      : { state: 'expired', value, fetchedAt, reason: why };
  }

  /** What is known; null while the question was not answered yet, or never asked. */
  known<C extends ReadChannel>(channel: C, question: Question<C>): WebsiteRead<ValueOf<C>> | null {
    const kept = this.fromKept(channel, question);
    const key = keyOf(channel, question);
    const told = this.questions.get(key)?.told ?? null;
    const read = kept ?? (told === null ? null : this.readOf(key, told));
    return read as WebsiteRead<ValueOf<C>> | null;
  }

  /**
   * {@link known}, when it is not being asked again: what a project may keep. An outdated word
   * that there is no such thing is left out too, being due to be asked again.
   */
  answered<C extends ReadChannel>(
    channel: C,
    question: Question<C>,
  ): WebsiteRead<ValueOf<C>> | null {
    const read = this.known(channel, question);
    if (read === null || this.fromKept(channel, question) !== null) return read;
    const key = keyOf(channel, question);
    const asked = this.questions.get(key)!;
    if (asked.pending !== null || asked.stale === true) return null;
    return read.state === 'none' && !this.isCurrent(key, asked.told!) ? null : read;
  }

  /** Whether there is nothing to ask now: a current answer, or a try that was made just now. */
  isSettled<C extends ReadChannel>(channel: C, question: Question<C>): boolean {
    if (this.fromKept(channel, question) !== null) return true;
    const key = keyOf(channel, question);
    const asked = this.questions.get(key);
    if (asked === undefined || asked.told === null || asked.stale === true) return false;
    if (this.isCurrent(key, asked.told)) return true;
    return asked.pending === null && this.now() - asked.failedAt < RETRY_AFTER_MS;
  }

  isPending<C extends ReadChannel>(channel: C, question: Question<C>): boolean {
    if (this.fromKept(channel, question) !== null) return false;
    return (this.questions.get(keyOf(channel, question))?.pending ?? null) !== null;
  }

  /**
   * Whether the website has yet to say anything of `question`: it was not asked, or could not be
   * before there were credentials.
   */
  isUnheard<C extends ReadChannel>(channel: C, question: Question<C>): boolean {
    const read = this.known(channel, question);
    if (read === null) return true;
    return this.usable === true && read.state === 'missing' && BARRING.has(read.reason);
  }

  /** Whether an answer in hand is to be asked for again and is not yet. */
  isDue<C extends ReadChannel>(channel: C, question: Question<C>): boolean {
    const told = this.questions.get(keyOf(channel, question))?.told;
    if (told == null || 'state' in told || this.isPending(channel, question)) return false;
    return !this.isSettled(channel, question);
  }

  /** Asks again for an answer that is due, or waits for it; what was never had is left. */
  async renew<C extends ReadChannel>(channel: C, question: Question<C>): Promise<void> {
    if (this.isDue(channel, question) || this.isPending(channel, question)) {
      await this.have(channel, question);
    }
  }

  /**
   * What the website has: a current answer as known, else looked for. A question that got nothing,
   * or nothing current, is asked again at the next need 30 s later, or after {@link forgetTries}.
   */
  async have<C extends ReadChannel>(
    channel: C,
    question: Question<C>,
  ): Promise<WebsiteRead<ValueOf<C>>> {
    const key = keyOf(channel, question);
    if (!this.isSettled(channel, question)) {
      const asked: Asked = this.questions.get(key) ?? {
        told: null,
        pending: null,
        failedAt: Number.NEGATIVE_INFINITY,
      };
      this.questions.set(key, asked);
      if (asked.pending === null) {
        asked.pending = this.look(channel, question)
          .catch((): Told => ({ state: 'missing', reason: 'other' }))
          .then((told) => {
            asked.pending = null;
            asked.stale = false;
            const current = this.isCurrent(key, this.newer(asked.told, told));
            asked.failedAt = current ? Number.NEGATIVE_INFINITY : this.now();
            this.tell(channel, asked, told);
            this.tellAsking();
          });
        this.tellAsking();
      }
      await asked.pending;
    }
    return this.known(channel, question) ?? { state: 'missing', reason: 'other' };
  }

  private tell(channel: ReadChannel, asked: Asked, told: Told): void {
    const next = this.newer(asked.told, told);
    // An expired answer given again leaves what was made of it as it is.
    if (sameData(asked.told, next)) return;
    asked.told = next;
    for (const listener of [...this.listeners]) listener(channel);
  }

  private tellAsking(): void {
    for (const listener of [...this.askingListeners]) listener();
  }

  forgetTries(): void {
    for (const asked of this.questions.values()) asked.failedAt = Number.NEGATIVE_INFINITY;
  }

  /**
   * Every answer is looked up again at its next need, where the cache may have a newer one; for a
   * project that follows the website again.
   */
  lookAgain(): void {
    for (const asked of this.questions.values()) asked.stale = true;
  }

  onAnswer(listener: Listener): void {
    this.listeners.add(listener);
  }

  /** Calls `listener` whenever a question starts or ends being asked. */
  onAsking(listener: () => void): void {
    this.askingListeners.add(listener);
  }

  /**
   * The questions of a job of the play, which waits `withinMs` in all: what is current is known,
   * and the rest is asked again at its first need. What the job is told is not known here until
   * {@link take}.
   */
  forJob(withinMs: number): PlayWebsite {
    const job = new PlayWebsite(this.bridge, this.now, this.date);
    job.until = this.now() + withinMs;
    job.usable = this.usable;
    // As it is now: a later change of the project is not the job's.
    const kept = this.source();
    job.keeping(() => kept);
    for (const [key, { told }] of this.questions) {
      const failedAt = Number.NEGATIVE_INFINITY;
      job.questions.set(key, { told, given: told, pending: null, failedAt });
    }
    return job;
  }

  /** How long the answers are waited for from now on, ms; undefined: until the website has answered. */
  get leftMs(): number | undefined {
    return this.until === null ? undefined : Math.max(0, Math.round(this.until - this.now()));
  }

  /**
   * What `job` was told is known from now on; a question still being asked, or answered
   * here meanwhile, keeps its own answer, which is waited for longer.
   */
  take(job: PlayWebsite): void {
    for (const [key, { told, given, failedAt }] of job.questions) {
      const asked: Asked = this.questions.get(key) ?? { told: null, pending: null, failedAt };
      if (told === null || asked.pending !== null) continue;
      // The play was answered after the job had gone on without.
      const has = asked.told !== null && this.isCurrent(key, asked.told);
      if (has && !this.isCurrent(key, told)) continue;
      this.questions.set(key, asked);
      asked.failedAt = Math.max(asked.failedAt, failedAt);
      if (told !== given) this.tell(channelOf(key), asked, told);
    }
  }

  private async look<C extends ReadChannel>(channel: C, question: Question<C>): Promise<Told> {
    const barred = await this.barredNow();
    if (barred !== null) return { state: 'missing', reason: barred };
    const { leftMs } = this;
    const terms: ReadTerms = {
      ...this.terms,
      ...(leftMs === undefined ? {} : { withinMs: leftMs }),
    };
    const request = { ...question, ...terms } as IpcRequest<C>;
    const result: IpcResult<IpcResponse<C>> = await this.bridge.invoke(channel, request);
    if (!result.ok) {
      const { code, message } = result.error;
      if (code === 'NOT_FOUND') return { value: null, fetchedAt: this.date(), why: null };
      // For a read that says it to the user (`Update now`).
      const limited = code === 'API_RATE_LIMITED' && this.terms.group !== undefined;
      const said = limited ? { said: message } : {};
      return { state: 'missing', reason: reasonOfCode(code), ...said };
    }
    const { value, fetchedAt, expired } = result.value;
    return { value, fetchedAt, why: expired === null ? null : reasonOfCode(expired) };
  }

  /** Why nothing can be asked; null when it can, which is then not looked at again. */
  private barredNow(): Promise<MissingReason | null> {
    if (this.barred !== null) return this.barred;
    const told = this.statesTold;
    const asked: Promise<MissingReason | null> = this.bridge
      .invoke('osuApi.status', {})
      .then((result) => (result.ok ? reasonOfState(result.value.state) : 'other'))
      .catch(() => 'other' as const)
      .then((reason) => {
        // A state told meanwhile is newer than this answer.
        if (told !== this.statesTold) return this.usable === true ? null : (reason ?? 'other');
        if (reason !== null) this.barred = null;
        if (reason !== 'other') this.setUsable(reason === null);
        return reason;
      });
    this.barred = asked;
    return asked;
  }
}

function keyOf(channel: ReadChannel, question: object): string {
  return `${channel} ${JSON.stringify(question)}`;
}

function channelOf(key: string): ReadChannel {
  return key.slice(0, key.indexOf(' ')) as ReadChannel;
}
