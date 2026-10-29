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

/**
 * pp with `decimals` decimals (0–2), thousands separated, never below 0: `1,234.5`; `—` when
 * unknown. Whole
 * numbers round as {@link formatPp} does; decimals are cut, not rounded, so that 99.99 never
 * reads 100.0.
 */
export function formatPpDecimals(pp: number | null, decimals: number): string {
  if (pp === null || !Number.isFinite(pp)) return '—';
  if (decimals <= 0) return groupDigits(Math.max(0, pp));
  const scale = 10 ** decimals;
  const value = Math.floor(Math.max(0, pp) * scale + 1e-7) / scale;
  const [whole, fraction] = value.toFixed(decimals).split('.');
  return `${groupDigits(Number(whole))}.${fraction}`;
}

/** A star rating with two decimals, rounded down as osu! shows it (5.999 is 5.99). */
export function formatStars(stars: number): string {
  // The small allowance keeps a value like 4.35 (434.999... after scaling) at 4.35.
  return (Math.floor(Math.max(0, stars) * 100 + 1e-7) / 100).toFixed(2);
}

/** A duration as `m:ss` (whole seconds, rounded down). */
export function formatClock(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A CSS colour `#rrggbb` as a number Pixi takes; white for anything else. */
export function colourNumber(css: string): number {
  return /^#[0-9a-f]{6}$/i.test(css) ? Number.parseInt(css.slice(1), 16) : 0xffffff;
}
