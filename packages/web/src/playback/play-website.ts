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
  'notConfigured' | 'keychainUnavailable' | 'unreachable' | 'refused' | 'other';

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

type ReadChannel = 'osuApi.beatmap' | 'osuApi.leaderboard' | 'osuApi.user' | 'osuApi.userBest';
/** What is asked on a channel; whether an expired answer will do is decided here. */
type Question<C extends ReadChannel> = IpcRequest<C> & { allowExpired?: never };
type Told<C extends ReadChannel> = NonNullable<IpcResponse<C>['value']>;

/** How long a question that got no fresh answer is not asked again, ms. */
const RETRY_AFTER_MS = 30_000;

interface Asked {
  read: WebsiteRead<unknown> | null;
  pending: Promise<void> | null;
  triedAt: number;
}

function reasonOfCode(code: ApiErrorCode): MissingReason {
  if (code === 'API_NOT_CONFIGURED') return 'notConfigured';
  if (code === 'API_UNREACHABLE') return 'unreachable';
  return code === 'API_UNAUTHORIZED' ? 'refused' : 'other';
}

function reasonOfState(state: OsuApiState): MissingReason | null {
  if (isApiUsable(state)) return null;
  return state === 'keychainUnavailable' ? 'keychainUnavailable' : 'notConfigured';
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
  if (read === null || !hasReason(read)) return false;
  return read.reason !== 'notConfigured' && read.reason !== 'keychainUnavailable';
}

/** The questions asked for one play, each once: whoever asks it again gets the same answer. */
export class PlayWebsite {
  private readonly bridge: Pick<OrdBridge, 'invoke'>;
  private readonly now: () => number;
  private readonly questions = new Map<string, Asked>();
  private readonly listeners = new Set<(channel: ReadChannel) => void>();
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
   * answer, is asked again at the next need 30 s later, or after {@link forgetTries}.
   */
  async have<C extends ReadChannel>(
    channel: C,
    question: Question<C>,
  ): Promise<WebsiteRead<Told<C>>> {
    const key = keyOf(channel, question);
    if (!this.isSettled(channel, question)) {
      const asked = this.questions.get(key) ?? { read: null, pending: null, triedAt: 0 };
      this.questions.set(key, asked);
      asked.pending ??= this.look(channel, question)
        .catch((): WebsiteRead<never> => ({ state: 'missing', reason: 'other' }))
        .then((told) => {
          asked.pending = null;
          asked.triedAt = this.now();
          // What is shown stays when even the expired answer is gone (the cache was cleared).
          const read =
            told.state === 'missing' && asked.read?.state === 'expired'
              ? { ...asked.read, reason: told.reason }
              : told;
          // An expired answer given again leaves what was made of it as it is.
          if (sameData(asked.read, read)) return;
          asked.read = read;
          for (const listener of [...this.listeners]) listener(channel);
        });
      await asked.pending;
    }
    return this.known(channel, question)!;
  }

  /** Every question that got nothing, or only an expired answer, is asked again at its next need. */
  forgetTries(): void {
    for (const asked of this.questions.values()) asked.triedAt = Number.NEGATIVE_INFINITY;
  }

  /** Calls `listener` whenever another answer to a question is known. */
  onAnswer(listener: (channel: ReadChannel) => void): void {
    this.listeners.add(listener);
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
