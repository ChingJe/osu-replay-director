// Questions about places that may not answer. What is not answered is noted: it is never a «no».

import type { OsuDoubt } from '@ord/core';
import type { DetectHost } from './detect.ts';

const DOUBTS: readonly OsuDoubt[] = ['damaged', 'unreadable', 'songs', 'noAnswer'];

/**
 * One at a time, over all inquiries: a question that hangs keeps one of Node's four file threads,
 * and with all of them taken the library's own files would wait too.
 */
let last: Promise<unknown> = Promise.resolve();

export class Inquiry {
  readonly #deadline: number;
  #doubt: OsuDoubt | null = null;

  constructor(limitMs: number) {
    this.#deadline = performance.now() + limitMs;
  }

  get doubt(): OsuDoubt | null {
    return this.#doubt;
  }

  note(doubt: OsuDoubt): void {
    if (this.#doubt === null || DOUBTS.indexOf(doubt) < DOUBTS.indexOf(this.#doubt)) {
      this.#doubt = doubt;
    }
  }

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

  through(host: DetectHost): DetectHost {
    return {
      ...host,
      kind: (target) => this.ask(() => host.kind(target), null),
      readText: (target) => this.ask(() => host.readText(target), null),
      queryRegistry: (key) => this.ask(() => host.queryRegistry(key), null),
    };
  }
}
