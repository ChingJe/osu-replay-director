/** A stored sample as read, less the option that reading adds to cards stored before it. */
export function withoutAddedExit<T>(read: T): T {
  return JSON.parse(
    JSON.stringify(read, (key, value: unknown) =>
      key === 'exit' && value === 'fade' ? undefined : value,
    ),
  ) as T;
}
