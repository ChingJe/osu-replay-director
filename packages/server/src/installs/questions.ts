const LIMIT_MS = 1500;

export async function within<T>(answer: Promise<T>, limitMs: number, otherwise: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(otherwise), limitMs);
  });
  try {
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
  }
}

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
      return within(turn, Math.max(0, left()), otherwise);
    };
  }
}
