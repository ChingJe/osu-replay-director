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

const MOST_ASKED = 3;

/**
 * Questions to places that may not answer, side by side: one that hangs keeps one of Node's four
 * file threads, and the last is for the library's own files. A place that does not answer is
 * joined, not asked again.
 */
export class PlaceQuestions<T> {
  readonly #answers = new Map<string, Promise<T>>();
  readonly #waiting: (() => void)[] = [];
  #asked = 0;

  ask(place: string, question: () => Promise<T>): Promise<T> {
    let answer = this.#answers.get(place);
    if (answer === undefined) {
      answer = this.#inTurn(question).finally(() => this.#answers.delete(place));
      this.#answers.set(place, answer);
    }
    return answer;
  }

  async #inTurn(question: () => Promise<T>): Promise<T> {
    while (this.#asked >= MOST_ASKED) {
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    }
    this.#asked++;
    try {
      return await question();
    } finally {
      this.#asked--;
      this.#waiting.shift()?.();
    }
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
