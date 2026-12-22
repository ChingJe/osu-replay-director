import { describe, expect, it } from 'vitest';
import { osuFile } from '../../../test-support/osu-file.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import type { SliderData } from '../src/beatmap/types.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { pathPositionAt } from '../src/objects/slider-path.ts';
import type { SliderPath } from '../src/objects/slider-path.ts';

interface Curve {
  name: string;
  /** The curve as the file gives it, from a head at (0, 0). */
  curve: string;
  length: number;
  /** The positions a fifth, two fifths, ... of the way along. */
  at: [x: number, y: number][];
}

/*
 * The numbers below are what osu!lazer makes of the curves: `Slider.Path` after decoding a file of
 * that format with ppy.osu.Game.Rulesets.Osu 2026.1124.0.
 */

/** In osu!lazer's own format. */
const LAZER_CURVES: Curve[] = [
  {
    name: 'a line, then a bezier',
    curve: 'L|B|100:0|200:100|300:0',
    length: 329.553,
    at: [
      [65.911, 0],
      [123.868, 21.008],
      [183.038, 48.549],
      [247.171, 38.87],
      [300, 0],
    ],
  },
  {
    name: 'an arc, then a bezier',
    curve: 'P|161:56|B|376:97|68:115|259:32|92:7',
    length: 710.122,
    at: [
      [133.576, 48.068],
      [271.508, 81.644],
      [339.657, 98.75],
      [199.373, 85.659],
      [92, 7],
    ],
  },
  {
    name: 'a line, then an arc',
    curve: 'L|100:0|P|100:100|200:100|200:0',
    length: 422.036,
    at: [
      [84.407, 0],
      [100, 68.814],
      [147.713, 120.654],
      [214.873, 78.109],
      [200, 0],
    ],
  },
  {
    name: 'two arcs',
    curve: 'P|75:145|P|170:75|300:145|410:20',
    length: 664.448,
    at: [
      [16.276, 121.03],
      [138.311, 123.965],
      [219.186, 128.336],
      [346.02, 129.554],
      [410, 20],
    ],
  },
  {
    name: 'a B-spline of degree 3',
    curve: 'B3|50:120|100:0|150:120|200:0|250:120|300:0',
    length: 417.995,
    at: [
      [44.255, 69.733],
      [117.495, 54.914],
      [182.505, 54.914],
      [255.745, 69.733],
      [300, 0],
    ],
  },
  {
    name: 'a B-spline of degree 2',
    curve: 'B2|50:120|100:0|150:120|200:0',
    length: 341.82,
    at: [
      [31.086, 60.751],
      [77.706, 53.881],
      [122.294, 53.881],
      [168.914, 60.751],
      [200, 0],
    ],
  },
  {
    name: 'a B-spline of degree 1',
    curve: 'B1|50:120|100:0|150:120',
    length: 390,
    at: [
      [30, 72],
      [60, 96],
      [90, 24],
      [120, 48],
      [150, 120],
    ],
  },
  {
    name: 'a B-spline with fewer points than its degree asks for',
    curve: 'B9|50:120|100:0|150:120',
    length: 208.683,
    at: [
      [20.089, 36.448],
      [54.204, 58.705],
      [95.796, 61.295],
      [129.911, 83.552],
      [150, 120],
    ],
  },
  {
    name: 'a B-spline cut in two by a repeated point',
    curve: 'B3|50:120|100:0|100:0|150:120|200:0|250:120|300:0',
    length: 451.062,
    at: [
      [58.239, 58.359],
      [106.769, 15.488],
      [166.44, 74.018],
      [250.115, 73.063],
      [300, 0],
    ],
  },
  {
    name: 'a perfect curve of two points',
    curve: 'P|120:90',
    length: 150,
    at: [
      [24, 18],
      [48, 36],
      [72, 54],
      [96, 72],
      [120, 90],
    ],
  },
  {
    name: 'a perfect curve of three points on a line',
    curve: 'P|60:60|120:120',
    length: 169.706,
    at: [
      [24, 24],
      [48, 48],
      [72, 72],
      [96, 96],
      [120, 120],
    ],
  },
  {
    name: 'a perfect curve of more points, cut in two by a repeated one',
    curve: 'P|100:0|100:100|100:100|200:100|200:0',
    length: 324.637,
    at: [
      [62.321, 14.92],
      [96.864, 67.749],
      [132.251, 96.864],
      [185.08, 62.321],
      [200, 0],
    ],
  },
  {
    name: 'a Catmull curve cut in two by a repeated point',
    curve: 'C|100:0|100:100|100:100|200:100|200:0',
    length: 408.382,
    at: [
      [81.02, -6.851],
      [104.222, 59.316],
      [140.401, 105.157],
      [207.1, 81.242],
      [200, 0],
    ],
  },
  {
    name: 'a line, then a Catmull curve',
    curve: 'L|60:0|C|60:80|140:80|140:0',
    length: 303.353,
    at: [
      [60, 0.557],
      [60, 61.228],
      [101.57, 85.147],
      [145.918, 60.33],
      [140, 0],
    ],
  },
  {
    name: 'a B-spline of degree 4 through many points',
    curve: 'B4|10:80|60:90|90:10|140:20|160:90|200:100|260:20|300:0',
    length: 428.928,
    at: [
      [34.061, 74.488],
      [101.063, 26.19],
      [161.924, 72.684],
      [233.129, 53.215],
      [300, 0],
    ],
  },
];

/** In a format of stable, whose perfect and Catmull curves follow other rules. */
const STABLE_CURVES: Curve[] = [
  {
    name: 'a line, then a bezier',
    curve: 'L|B|300:0|300:300|0:300|0:10',
    length: 893.589,
    at: [
      [178.718, 0],
      [295.977, 57.242],
      [210.952, 208.055],
      [50.694, 177.69],
      [0, 10],
    ],
  },
  {
    name: 'a bezier, then a line',
    curve: 'B|100:0|200:100|300:0|L|300:200|100:200',
    length: 606.679,
    at: [
      [117.679, 27.599],
      [233.681, 63.052],
      [297.846, 157.406],
      [221.336, 200],
      [100, 200],
    ],
  },
  {
    name: 'a perfect curve of four points with the next one, then a line',
    curve: 'P|75:145|170:75|L|300:145|410:20',
    length: 514.935,
    at: [
      [65.764, 77.634],
      [163.887, 106.051],
      [264.115, 128.646],
      [341.964, 97.314],
      [410, 20],
    ],
  },
  {
    name: 'two arcs',
    curve: 'P|75:145|P|170:75|300:145|410:20',
    length: 664.448,
    at: [
      [16.276, 121.03],
      [138.311, 123.965],
      [219.186, 128.336],
      [346.02, 129.554],
      [410, 20],
    ],
  },
  {
    name: 'three points on a line, the last from the next segment',
    curve: 'P|100:0|L|200:0|200:100',
    length: 300,
    at: [
      [60, 0],
      [120, 0],
      [180, 0],
      [200, 40],
      [200, 100],
    ],
  },
  {
    name: 'a B-spline of degree 3',
    curve: 'B3|50:120|100:0|150:120|200:0|250:120|300:0',
    length: 417.995,
    at: [
      [44.255, 69.733],
      [117.495, 54.914],
      [182.505, 54.914],
      [255.745, 69.733],
      [300, 0],
    ],
  },
  {
    name: 'a Catmull curve that a repeated point does not cut, then a line',
    curve: 'C|60:80|140:80|140:80|140:0|200:60|L|300:60',
    length: 469.835,
    at: [
      [48.871, 71.044],
      [138.343, 80.123],
      [139.193, 0.753],
      [206.385, 61.952],
      [300, 60],
    ],
  },
  {
    name: 'a perfect curve of two points',
    curve: 'P|100:0',
    length: 100,
    at: [
      [20, 0],
      [40, 0],
      [60, 0],
      [80, 0],
      [100, 0],
    ],
  },
  {
    name: 'a perfect curve of three points on a line',
    curve: 'P|60:60|120:120',
    length: 169.706,
    at: [
      [24, 24],
      [48, 48],
      [72, 72],
      [96, 96],
      [120, 120],
    ],
  },
  {
    name: 'a perfect curve that folds back on its line',
    curve: 'P|300:0|100:0',
    length: 500,
    at: [
      [100, 0],
      [200, 0],
      [300, 0],
      [200, 0],
      [100, 0],
    ],
  },
];

function pathOf(curve: string, formatVersion: number): SliderPath {
  const text = osuFile({ formatVersion, hitObjects: [`0,0,1000,2,0,${curve},1`] });
  const slider = processBeatmap(parseBeatmap(text, 'stable'), { mods: [] }).hitObjects[0];
  if (slider?.kind !== 'slider') throw new Error('expected a slider');
  return slider.path;
}

function curveOf(curve: string, formatVersion: number): SliderData['curve'] | undefined {
  const text = osuFile({ formatVersion, hitObjects: [`0,0,1000,2,0,${curve},1`] });
  return (parseBeatmap(text, 'stable').hitObjects[0] as SliderData | undefined)?.curve;
}

function expectCurve({ curve, length, at }: Curve, formatVersion: number): void {
  const path = pathOf(curve, formatVersion);
  expect(path.length).toBeCloseTo(length, 2);
  at.forEach(([x, y], index) => {
    const position = pathPositionAt(path, (index + 1) / at.length);
    expect(position.x).toBeCloseTo(x, 2);
    expect(position.y).toBeCloseTo(y, 2);
  });
}

describe('slider curves', () => {
  it.each(LAZER_CURVES)('of format v128: $name', (curve) => {
    expectCurve(curve, 128);
  });

  it.each(STABLE_CURVES)('of format v14: $name', (curve) => {
    expectCurve(curve, 14);
  });

  it.each([14, 128])(
    'are read as segments that begin at their own first point (v%d)',
    (version) => {
      expect(curveOf('L|B3|100:0|200:100|C|300:0', version)).toEqual([
        { type: 'L', points: [] },
        {
          type: 'B',
          degree: 3,
          points: [
            { x: 100, y: 0 },
            { x: 200, y: 100 },
          ],
        },
        { type: 'C', points: [{ x: 300, y: 0 }] },
      ]);
    },
  );

  it('are dropped when a B-spline has an absurd degree', () => {
    expect(curveOf('B32|100:0|200:100', 128)).toHaveLength(1);
    expect(curveOf('B33|100:0|200:100', 128)).toBeUndefined();
  });

  it.each([14, 128])('are dropped when a later segment has no point (v%d)', (version) => {
    expect(curveOf('L|100:0|P', version)).toBeUndefined();
    expect(curveOf('L|100:0|B|P|200:0', version)).toBeUndefined();
  });
});
