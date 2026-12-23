/**
 * The one order in which the website's data of a play is looked for, for everything that draws,
 * writes or exports the play; and what became of each question.
 */

import type {
  ApiErrorCode,
  IpcRequest,
  IpcResponse,
  IpcResult,
  OrdBridge,
  OsuApiState,
} from '@ord/core';
import { sameData } from '@ord/core';
import { isApiUsable } from './api-usable.ts';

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
  | { readonly state: 'missing'; readonly reason: MissingReason };

export type ReadChannel =
  'osuApi.beatmap' | 'osuApi.leaderboard' | 'osuApi.user' | 'osuApi.userBest';
/** What is asked on a channel; whether an expired answer will do is decided here. */
type Question<C extends ReadChannel> = IpcRequest<C> & { allowExpired?: never };
type Told<C extends ReadChannel> = NonNullable<IpcResponse<C>['value']>;

/** How long a question that got no fresh answer is not asked again, ms. */
const RETRY_AFTER_MS = 30_000;

/** How much longer a question is waited for once there is a hurry: what is kept is told by then, ms. */
const GRACE_MS = 1000;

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
  /** Someone went on without the answer that is still to come. */
  isGivenUp: boolean;
}

type Listener = (channel: ReadChannel, isLate: boolean) => void;

function signal(): { readonly promise: Promise<void>; readonly resolve: () => void } {
  let resolve = (): void => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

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

/** Whether `read` is missing though the osu! API is set up. */
export function isLost(read: WebsiteRead<unknown> | null): boolean {
  return (
    read?.state === 'missing' &&
    read.reason !== 'notConfigured' &&
    read.reason !== 'keychainUnavailable'
  );
}

/** The questions asked for one play, each once: whoever asks it again gets the same answer. */
export class PlayWebsite {
  private readonly bridge: Pick<OrdBridge, 'invoke'>;
  private readonly now: () => number;
  private readonly questions = new Map<string, Asked>();
  private readonly listeners = new Set<Listener>();
  private hurries = 0;
  /** Resolves when a {@link hurry} begins. */
  private hurried = signal();
  /** The waits a hurry has cut short already: none is given its grace twice. */
  private readonly overdue = new WeakSet<Promise<unknown>>();
  private barred: Promise<MissingReason | null> | null = null;

  constructor(bridge: Pick<OrdBridge, 'invoke'>, now: () => number = () => performance.now()) {
    this.bridge = bridge;
    this.now = now;
  }

  /** What is known; null while the question was not answered yet, or never asked. */
  known<C extends ReadChannel>(channel: C, question: Question<C>): WebsiteRead<Told<C>> | null {
    const read = this.questions.get(keyOf(channel, question))?.read ?? null;
    return read as WebsiteRead<Told<C>> | null;
  }

  /** Whether {@link have} would answer at once. */
  isSettled<C extends ReadChannel>(channel: C, question: Question<C>): boolean {
    const asked = this.questions.get(keyOf(channel, question));
    if (asked === undefined || asked.read === null) return false;
    if (!hasReason(asked.read)) return true;
    return asked.pending === null && this.now() - asked.triedAt < RETRY_AFTER_MS;
  }

  isPending<C extends ReadChannel>(channel: C, question: Question<C>): boolean {
    return (this.questions.get(keyOf(channel, question))?.pending ?? null) !== null;
  }

  /**
   * What the website has: as known, else looked for. A question that got nothing, or only an expired
   * answer, is asked again at the next need 30 s later, or after {@link forgetTries}. One that a
   * {@link hurry} went on without is told as it is known by then.
   */
  async have<C extends ReadChannel>(
    channel: C,
    question: Question<C>,
  ): Promise<WebsiteRead<Told<C>>> {
    const key = keyOf(channel, question);
    if (!this.isSettled(channel, question)) {
      const asked = this.questions.get(key) ?? {
        read: null,
        pending: null,
        triedAt: 0,
        isGivenUp: false,
      };
      this.questions.set(key, asked);
      asked.pending ??= this.look(channel, question)
        .catch((): WebsiteRead<never> => ({ state: 'missing', reason: 'other' }))
        .then((told) => {
          asked.pending = null;
          asked.triedAt = this.now();
          const isLate = asked.isGivenUp;
          asked.isGivenUp = false;
          // What is shown stays when even the expired answer is gone (the cache was cleared).
          const read =
            told.state === 'missing' && asked.read?.state === 'expired'
              ? { ...asked.read, reason: told.reason }
              : told;
          // An expired answer given again leaves what was made of it as it is.
          if (sameData(asked.read, read)) return;
          asked.read = read;
          for (const listener of [...this.listeners]) listener(channel, isLate);
        });
      const { pending } = asked;
      await this.inTime(pending);
      asked.isGivenUp ||= asked.pending === pending;
    }
    return this.known(channel, question) ?? { state: 'missing', reason: 'other' };
  }

  /** Every question that got nothing, or only an expired answer, is asked again at its next need. */
  forgetTries(): void {
    for (const asked of this.questions.values()) asked.triedAt = Number.NEGATIVE_INFINITY;
  }

  /**
   * Calls `listener` whenever another answer to a question is known; `isLate` when a hurry went on
   * without it.
   */
  onAnswer(listener: Listener): void {
    this.listeners.add(listener);
  }

  /**
   * Until the returned function is called, nothing of the website is waited for much longer: who
   * waits goes on with what is known. What is asked stays asked, and its answer is told when it comes.
   */
  hurry(): () => void {
    this.hurries++;
    this.hurried.resolve();
    let isOver = false;
    return () => {
      if (isOver) return;
      isOver = true;
      this.hurries--;
      if (this.hurries === 0) this.hurried = signal();
    };
  }

  /** What `pending`, which waits for the website, gives; null when a {@link hurry} goes on without it. */
  async inTime<T>(pending: Promise<T>): Promise<T | null> {
    const over = this.hurried.promise.then(async () => {
      if (!this.overdue.has(pending)) await wait(GRACE_MS);
      this.overdue.add(pending);
      return null;
    });
    return Promise.race([pending, over]);
  }

  private async look<C extends ReadChannel>(
    channel: C,
    question: Question<C>,
  ): Promise<WebsiteRead<Told<C>>> {
    const barred = await this.barredNow();
    if (barred !== null) return { state: 'missing', reason: barred };
    const request = { ...question, allowExpired: true } as IpcRequest<C>;
    const result: IpcResult<IpcResponse<C>> = await this.bridge.invoke(channel, request);
    if (!result.ok) {
      const { code } = result.error;
      return code === 'NOT_FOUND'
        ? { state: 'none' }
        : { state: 'missing', reason: reasonOfCode(code) };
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
