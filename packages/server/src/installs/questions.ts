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

class Turns {
  readonly #most: number;
  readonly #waiting: (() => void)[] = [];
  #taken = 0;

  constructor(most: number) {
    this.#most = most;
  }

  async run<T>(question: () => Promise<T>): Promise<T> {
    while (this.#taken >= this.#most) {
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    }
    this.#taken++;
    try {
      return await question();
    } finally {
      this.#taken--;
      this.#waiting.shift()?.();
    }
  }
}

/**
 * Of all questions here together: one that hangs keeps one of Node's four file threads, and with
 * all of them taken the library's own files would wait too.
 */
const fileThreads = new Turns(3);
const MOST_PLACES = 2;

/**
 * Questions to places that may not answer, a few at a time, so that `Questions` get their turn.
 * One that hangs is joined, not asked again.
 */
export class PlaceQuestions<T> {
  readonly #answers = new Map<string, Promise<T>>();
  readonly #turns = new Turns(MOST_PLACES);

  ask(place: string, question: () => Promise<T>): Promise<T> {
    let answer = this.#answers.get(place);
    if (answer === undefined) {
      answer = this.#turns
        .run(() => fileThreads.run(question))
        .finally(() => this.#answers.delete(place));
      this.#answers.set(place, answer);
    }
    return answer;
  }
}

/** Answers `otherwise` when the question fails, or is not answered in time. */
export type Ask = <T>(question: () => Promise<T>, otherwise: T) => Promise<T>;

/** Questions to places that may not answer, one at a time, each round with a time limit. */
export class Questions {
  #last: Promise<unknown> = Promise.resolve();

  round(): Ask {
    const deadline = performance.now() + LIMIT_MS;
    const left = (): number => deadline - performance.now();
    return async (question, otherwise) => {
      const turn = this.#last
        .then(() => fileThreads.run(async () => (left() > 0 ? question() : otherwise)))
        .catch(() => otherwise);
      this.#last = turn;
      return within(turn, Math.max(0, left()), otherwise);
    };
  }
}
