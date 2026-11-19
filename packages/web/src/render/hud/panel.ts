/** Colour mixing for the overlays' and the scenes' drawing, on Pixi's 0xrrggbb numbers. */

/** `a` mixed with `b`, `t` of the way (0–1), channel by channel. */
export function mixColour(a: number, b: number, t: number): number {
  let mixed = 0;
  for (const shift of [16, 8, 0]) {
    const from = (a >> shift) & 0xff;
    const to = (b >> shift) & 0xff;
    mixed |= Math.round(from + (to - from) * t) << shift;
  }
  return mixed;
}
