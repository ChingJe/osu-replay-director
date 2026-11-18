/** How the information widgets write their numbers. */

/** A whole number with thousands separators: `1,234,567`. */
export function groupDigits(value: number): string {
  const whole = Math.round(Math.abs(value));
  const digits = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return value < 0 && whole > 0 ? `-${digits}` : digits;
}

/** pp, rounded to a whole number: `123`; `—` when unknown. */
export function formatPp(pp: number | null): string {
  return pp === null || !Number.isFinite(pp) ? '—' : groupDigits(pp);
}

/** A star rating with two decimals, rounded down as osu! shows it (5.999 is 5.99). */
export function formatStars(stars: number): string {
  // The small allowance keeps a value like 4.35 (434.999... after scaling) at 4.35.
  return (Math.floor(Math.max(0, stars) * 100 + 1e-7) / 100).toFixed(2);
}
