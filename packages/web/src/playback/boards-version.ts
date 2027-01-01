interface Played {
  readonly widgetFeed: { readonly boardsVersion: number } | null;
}

/** Changes with every board that arrives, for whichever play of the video it is. */
export function boardsVersionOf(
  first: Played | null | undefined,
  others: readonly { readonly session: Played | null }[],
): number {
  return [first, ...others.map(({ session }) => session)].reduce(
    (sum, session) => sum + (session?.widgetFeed?.boardsVersion ?? 0),
    0,
  );
}
