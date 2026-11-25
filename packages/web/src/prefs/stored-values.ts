/** `value` when it is one of `options`, else `fallback`: reads a stored choice. */
export function optionOr<T>(options: readonly T[], value: unknown, fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}
