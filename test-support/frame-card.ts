// A test card for the frame read-back and colour tests: opaque RGBA bytes, top row first, with
// every kind of area the conversion to video colour has to get right. Bands, top to bottom:
// a grey ramp, flat colour blocks (the primaries, secondaries, white, black), 1-pixel
// checkerboards and 2-pixel stripes of two hues, and deterministic noise. Sizes are
// multiples of 32 wide and of 16 high.

export interface Card {
  width: number;
  height: number;
  /** `width × height × 4` bytes. */
  rgba: Uint8Array;
  /** Rows of each band: `[name, first row, end row)`. */
  bands: ReadonlyArray<readonly [string, number, number]>;
}

const BLOCKS: ReadonlyArray<readonly [number, number, number]> = [
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255],
  [0, 255, 255],
  [255, 0, 255],
  [255, 255, 0],
  [255, 255, 255],
  [0, 0, 0],
];

/** The test card of `width × height` (multiples of 32 and 16). */
export function testCard(width: number, height: number): Card {
  if (width % 32 !== 0 || height % 16 !== 0) throw new Error('The card needs 32 × 16 multiples.');
  const rgba = new Uint8Array(width * height * 4);
  const quarter = height / 4;
  let seed = 12345;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const band = Math.floor(y / quarter);
      let color: readonly [number, number, number];
      if (band === 0) {
        const grey = Math.floor((x * 256) / width);
        color = [grey, grey, grey];
      } else if (band === 1) {
        color = BLOCKS[Math.floor((x * BLOCKS.length) / width)] ?? [0, 0, 0];
      } else if (band === 2) {
        if (x < width / 2) {
          color = (x + y) % 2 === 0 ? [255, 0, 0] : [0, 0, 255];
        } else {
          color = Math.floor(x / 2) % 2 === 0 ? [30, 200, 90] : [220, 40, 90];
        }
      } else {
        color = [random() * 256, random() * 256, random() * 256].map(Math.floor) as [
          number,
          number,
          number,
        ];
      }
      const at = (y * width + x) * 4;
      rgba[at] = color[0];
      rgba[at + 1] = color[1];
      rgba[at + 2] = color[2];
      rgba[at + 3] = 255;
    }
  }
  const bands = (['ramp', 'blocks', 'checker', 'noise'] as const).map(
    (name, index) => [name, index * quarter, (index + 1) * quarter] as const,
  );
  return { width, height, rgba, bands };
}
