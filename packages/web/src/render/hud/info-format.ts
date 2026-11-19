/** How the information widgets write their numbers. */

/** A star rating with two decimals, rounded down as osu! shows it (5.999 is 5.99). */
export function formatStars(stars: number): string {
  // The small allowance keeps a value like 4.35 (434.999... after scaling) at 4.35.
  return (Math.floor(Math.max(0, stars) * 100 + 1e-7) / 100).toFixed(2);
}
