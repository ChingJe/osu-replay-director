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

/** Darker or lighter than `colour`, whichever is further from it; `times` over for more. */
export const lip = (colour: string, times = 1): string => {
  const share = (once: number) => Math.round((1 - (1 - once) ** times) * 1000) / 1000;
  const dark = `mix(${colour}, #000000, ${share(0.3)})`;
  const light = `mix(${colour}, #ffffff, ${share(0.26)})`;
  const own = `(luma(${colour}) + 0.05)`;
  return `${own} * ${own} > (luma(${dark}) + 0.05) * (luma(${light}) + 0.05) ? ${dark} : ${light}`;
};

/** The WCAG contrast ratio of two colours, 1 to 21. */
export const contrast = (a: string, b: string): string =>
  `(max(luma(${a}), luma(${b})) + 0.05) / (min(luma(${a}), luma(${b})) + 0.05)`;

export const apart = (colour: string): string =>
  `luma(${colour}) > 0.18 ? mix(${colour}, #000000, 0.55) : mix(${colour}, #ffffff, 0.55)`;
