const LIMIT_MS = 1500;

/** Answers `otherwise` when the question fails, or is not answered in time. */
export type Ask = <T>(question: () => Promise<T>, otherwise: T) => Promise<T>;

/**
 * Questions to places that may not answer, one at a time: one that hangs keeps one of Node's four
 * file threads, and with all of them taken the library's own files would wait too.
 */
export class Questions {
  #last: Promise<unknown> = Promise.resolve();

  /** What is asked through the function returned has 1.5 s, all together. */
  round(): Ask {
    const deadline = performance.now() + LIMIT_MS;
    const left = (): number => deadline - performance.now();
    return async (question, otherwise) => {
      const turn = this.#last
        .then(() => (left() > 0 ? question() : otherwise))
        .catch(() => otherwise);
      this.#last = turn;
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<typeof otherwise>((resolve) => {
        timer = setTimeout(() => resolve(otherwise), Math.max(0, left()));
      });
      try {
        return await Promise.race([turn, late]);
      } finally {
        clearTimeout(timer);
      }
    };
  }
}
