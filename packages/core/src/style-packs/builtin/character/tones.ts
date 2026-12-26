/**
 * Expressions that work out the tones a character draws besides the colours the user picks: sides,
 * edges and lines that stay apart from the colour they are made from, whatever it is.
 */

export const shade = (colour: string, k: number): string =>
  `luma(${colour}) < 0.012 ? mix(${colour}, #ffffff, ${k * 0.45}) : mix(${colour}, #000000, ${k})`;

export const lift = (colour: string, k: number): string =>
  `luma(${colour}) > 0.8 ? mix(${colour}, #000000, ${k * 0.35}) : mix(${colour}, #ffffff, ${k})`;

export const line = (colour: string): string =>
  `luma(${colour}) < 0.02 ? mix(${colour}, #ffffff, 0.36) : mix(${colour}, #14121c, 0.82)`;

export const lip = (colour: string): string =>
  `luma(${colour}) > 0.3 ? mix(${colour}, #000000, 0.3) : mix(${colour}, #ffffff, 0.26)`;

/** The WCAG contrast ratio of two colours, 1 to 21. */
export const contrast = (a: string, b: string): string =>
  `(max(luma(${a}), luma(${b})) + 0.05) / (min(luma(${a}), luma(${b})) + 0.05)`;

export const apart = (colour: string): string =>
  `luma(${colour}) > 0.18 ? mix(${colour}, #000000, 0.55) : mix(${colour}, #ffffff, 0.55)`;
