/** A stored sample as read, less the option that reading adds to looks stored before it. */
export function withoutAddedCountry<T>(read: T): T {
  return JSON.parse(
    JSON.stringify(read, (key, value: unknown) =>
      key === 'countryAs' && value === 'code' ? undefined : value,
    ),
  ) as T;
}
