// Questions about places that may not answer. What is not answered is noted: it is never a «no».

import type { OsuDoubt } from '@ord/core';
import type { DetectHost } from './detect.ts';

/** The one that tells the user most first. */
const DOUBTS: readonly OsuDoubt[] = ['damaged', 'unreadable', 'songs', 'noAnswer'];

/**
 * The end of the last question. They are asked one at a time, over all inquiries: one that hangs
 * keeps a thread of Node's few, and with several of them the library's own files would wait too.
 */
let last: Promise<unknown> = Promise.resolve();

export class Inquiry {
  readonly #deadline: number;
  #doubt: OsuDoubt | null = null;

  /** Everything asked is to be answered within `limitMs` from now. */
  constructor(limitMs: number) {
    this.#deadline = performance.now() + limitMs;
  }

  /** What was not answered; null when everything was. */
  get doubt(): OsuDoubt | null {
    return this.#doubt;
  }

  note(doubt: OsuDoubt): void {
    if (this.#doubt === null || DOUBTS.indexOf(doubt) < DOUBTS.indexOf(this.#doubt)) {
      this.#doubt = doubt;
    }
  }

  /** The answer to `question`; `otherwise`, noted as a doubt, when it fails or comes too late. */
  async ask<T>(question: () => Promise<T>, otherwise: T): Promise<T> {
    const turn = last.then(() => {
      if (performance.now() >= this.#deadline) throw new Error('Too late.');
      return question();
    });
    last = turn.catch(() => {});
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      const left = Math.max(0, this.#deadline - performance.now());
      timer = setTimeout(() => reject(new Error('Too late.')), left);
    });
    try {
      return await Promise.race([turn, late]);
    } catch {
      this.note('noAnswer');
      return otherwise;
    } finally {
      clearTimeout(timer);
    }
  }

  /** `host`, asked through this inquiry: its questions have an answer always. */
  through(host: DetectHost): DetectHost {
    return {
      ...host,
      kind: (target) => this.ask(() => host.kind(target), null),
      readText: (target) => this.ask(() => host.readText(target), null),
      queryRegistry: (key) => this.ask(() => host.queryRegistry(key), null),
    };
  }
}
