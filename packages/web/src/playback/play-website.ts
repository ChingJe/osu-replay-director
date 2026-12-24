/**
 * The one order in which the website's data of a play is looked for, for everything that draws,
 * writes or exports the play; and what became of each question.
 */

import type {
  ApiErrorCode,
  IpcRequest,
  IpcResponse,
  IpcResult,
  KeptWebsite,
  OrdBridge,
  OsuApiState,
  ReadTerms,
} from '@ord/core';
import { sameData } from '@ord/core';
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
      /** Why the website gave no newer one. */
      readonly reason: MissingReason;
    }
  | { readonly state: 'none' }
  | {
      readonly state: 'missing';
      readonly reason: MissingReason;
      /** What was said of a request limit, in words to show. */
      readonly said?: string;
    };

export type ReadChannel =
  'osuApi.beatmap' | 'osuApi.leaderboard' | 'osuApi.user' | 'osuApi.userBest';
/** What is asked on a channel; the terms it is asked on are decided here. */
type Question<C extends ReadChannel> = IpcRequest<C> & { [T in keyof ReadTerms]?: never };
type Told<C extends ReadChannel> = NonNullable<IpcResponse<C>['value']>;

/** How long a question that got no fresh answer is not asked again, ms. */
const RETRY_AFTER_MS = 30_000;

/** The states of the API in which nothing is asked. */
const BARRING: ReadonlySet<string> = new Set<MissingReason>([
  'notConfigured',
  'keychainUnavailable',
  'newerFile',
]);

interface Asked {
  read: WebsiteRead<unknown> | null;
  pending: Promise<void> | null;
  triedAt: number;
  /** Looked up again at its next need; `read` is known until then. */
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
): read is Extract<WebsiteRead<unknown>, { reason: MissingReason }> {
  return read.state === 'expired' || read.state === 'missing';
}

/** Whether the website, asked `read`'s question again, could give more. */
export function isWanting(read: WebsiteRead<unknown> | null): boolean {
  return read !== null && hasReason(read) && !BARRING.has(read.reason);
}

/** What is known after `told`: an expired answer stays when even that is gone (the cache was cleared). */
function newer(known: WebsiteRead<unknown> | null, told: WebsiteRead<unknown>): typeof told {
  return told.state === 'missing' && known?.state === 'expired'
    ? { ...known, reason: told.reason }
    : told;
}

/** Whether `read` is missing though the osu! API is set up. */
export function isLost(read: WebsiteRead<unknown> | null): boolean {
  return read?.state === 'missing' && !BARRING.has(read.reason);
}

/** The questions asked for one play, each once: whoever asks it again gets the same answer. */
export class PlayWebsite {
  private readonly bridge: Pick<OrdBridge, 'invoke'>;
  private readonly now: () => number;
  private readonly questions = new Map<string, Asked>();
  private readonly listeners = new Set<Listener>();
  /** When its answers are waited for no longer, on `now`'s clock; null: until the website has answered. */
  private until: number | null = null;
  private barred: Promise<MissingReason | null> | null = null;
  private source: () => KeptWebsite | undefined = () => undefined;
  private terms: ReadTerms = { allowExpired: true };

  constructor(bridge: Pick<OrdBridge, 'invoke'>, now: () => number = () => performance.now()) {
    this.bridge = bridge;
    this.now = now;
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

  private fromKept(channel: ReadChannel, question: object): WebsiteRead<unknown> | null {
    const kept = this.source();
    return kept === undefined ? null : keptAnswer(kept, channel, question);
  }

  /** The kept data changed: what is made of the answers is made again. */
  keptChanged(): void {
    for (const listener of [...this.listeners]) listener('osuApi.leaderboard');
  }

  /** What is known; null while the question was not answered yet, or never asked. */
  known<C extends ReadChannel>(channel: C, question: Question<C>): WebsiteRead<Told<C>> | null {
    const read =
      this.fromKept(channel, question) ??
      this.questions.get(keyOf(channel, question))?.read ??
      null;
    return read as WebsiteRead<Told<C>> | null;
  }

  isSettled<C extends ReadChannel>(channel: C, question: Question<C>): boolean {
    if (this.fromKept(channel, question) !== null) return true;
    const asked = this.questions.get(keyOf(channel, question));
    if (asked === undefined || asked.read === null || asked.stale === true) return false;
    if (!hasReason(asked.read)) return true;
    return asked.pending === null && this.now() - asked.triedAt < RETRY_AFTER_MS;
  }

  isPending<C extends ReadChannel>(channel: C, question: Question<C>): boolean {
    if (this.fromKept(channel, question) !== null) return false;
    return (this.questions.get(keyOf(channel, question))?.pending ?? null) !== null;
  }

  /**
   * What the website has: as known, else looked for. A question that got nothing, or only an expired
   * answer, is asked again at the next need 30 s later, or after {@link forgetTries}.
   */
  async have<C extends ReadChannel>(
    channel: C,
    question: Question<C>,
  ): Promise<WebsiteRead<Told<C>>> {
    const key = keyOf(channel, question);
    if (!this.isSettled(channel, question)) {
      const asked: Asked = this.questions.get(key) ?? { read: null, pending: null, triedAt: 0 };
      this.questions.set(key, asked);
      asked.pending ??= this.look(channel, question)
        .catch((): WebsiteRead<never> => ({ state: 'missing', reason: 'other' }))
        .then((told) => {
          asked.pending = null;
          asked.stale = false;
          asked.triedAt = this.now();
          this.tell(channel, asked, told);
        });
      await asked.pending;
    }
    return this.known(channel, question) ?? { state: 'missing', reason: 'other' };
  }

  private tell(channel: ReadChannel, asked: Asked, told: WebsiteRead<unknown>): void {
    const read = newer(asked.read, told);
    // An expired answer given again leaves what was made of it as it is.
    if (sameData(asked.read, read)) return;
    asked.read = read;
    for (const listener of [...this.listeners]) listener(channel);
  }

  forgetTries(): void {
    for (const asked of this.questions.values()) asked.triedAt = Number.NEGATIVE_INFINITY;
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

  /**
   * The questions of a job of the play, which waits `withinMs` in all: what is fresh is known, and
   * the rest is asked again at its first need. What the job is told is not known here until
   * {@link take}.
   */
  forJob(withinMs: number): PlayWebsite {
    const job = new PlayWebsite(this.bridge, this.now);
    job.until = this.now() + withinMs;
    // As it is now: a later change of the project is not the job's.
    const kept = this.source();
    job.keeping(() => kept);
    for (const [key, { read }] of this.questions) {
      job.questions.set(key, { read, pending: null, triedAt: Number.NEGATIVE_INFINITY });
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
    for (const [key, { read, triedAt }] of job.questions) {
      const asked: Asked = this.questions.get(key) ?? { read: null, pending: null, triedAt };
      if (read === null || asked.pending !== null) continue;
      // The play was answered after the job had gone on without.
      if (asked.read !== null && !hasReason(asked.read) && hasReason(read)) continue;
      this.questions.set(key, asked);
      asked.triedAt = Math.max(asked.triedAt, triedAt);
      this.tell(channelOf(key), asked, read);
    }
  }

  private async look<C extends ReadChannel>(
    channel: C,
    question: Question<C>,
  ): Promise<WebsiteRead<Told<C>>> {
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
      if (code === 'NOT_FOUND') return { state: 'none' };
      // For a read that says it to the user (`Update now`).
      const limited = code === 'API_RATE_LIMITED' && this.terms.group !== undefined;
      const said = limited ? { said: message } : {};
      return { state: 'missing', reason: reasonOfCode(code), ...said };
    }
    const { value, fetchedAt, expired } = result.value;
    if (value === null) return { state: 'none' };
    const had = { value: value as Told<C>, fetchedAt };
    return expired === null
      ? { state: 'fresh', ...had }
      : { state: 'expired', ...had, reason: reasonOfCode(expired) };
  }

  /** Why nothing can be asked; null when it can, which is then not looked at again. */
  private barredNow(): Promise<MissingReason | null> {
    this.barred ??= this.bridge
      .invoke('osuApi.status', {})
      .then((result) => (result.ok ? reasonOfState(result.value.state) : 'other'))
      .catch(() => 'other' as const)
      .then((reason) => {
        if (reason !== null) this.barred = null;
        return reason;
      });
    return this.barred;
  }
}

function keyOf(channel: ReadChannel, question: object): string {
  return `${channel} ${JSON.stringify(question)}`;
}

function channelOf(key: string): ReadChannel {
  return key.slice(0, key.indexOf(' ')) as ReadChannel;
}
