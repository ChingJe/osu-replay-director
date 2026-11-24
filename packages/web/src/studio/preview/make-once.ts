/**
 * Starts making something asynchronously once for each key: while a make is under way, or when it
 * has been kept, a second ask for the key does nothing. A make that fails is forgotten (the key is
 * free again), so the next ask tries it again and nothing waits for it.
 */

/** The makes under way, by key. */
export type Making = Map<string, Promise<void>>;

/**
 * Makes `key` with `create` unless it is under way or `has(key)`; `done` takes the result, `failed`
 * the error. Either way the key leaves `making` before they are called.
 */
export function makeOnce<T>(
  making: Making,
  key: string,
  has: (key: string) => boolean,
  create: () => Promise<T>,
  done: (value: T) => void,
  failed: (error: unknown) => void,
): void {
  if (has(key) || making.has(key)) return;
  const started = create().then(
    (value) => {
      making.delete(key);
      done(value);
    },
    (error: unknown) => {
      making.delete(key);
      failed(error);
    },
  );
  making.set(key, started);
}
