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

/**
 * Curves only osu!lazer's own format can hold. The numbers are what osu!lazer makes of them:
 * `Slider.Path` after decoding a v128 file with ppy.osu.Game.Rulesets.Osu 2026.1124.0.
 */
const CURVES: Curve[] = [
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

function pathOf(curve: string, formatVersion: number): SliderPath {
  const text = osuFile({ formatVersion, hitObjects: [`0,0,1000,2,0,${curve},1`] });
  const slider = processBeatmap(parseBeatmap(text), { mods: [] }).hitObjects[0];
  if (slider?.kind !== 'slider') throw new Error('expected a slider');
  return slider.path;
}

function curveOf(curve: string, formatVersion: number): SliderData['curve'] | undefined {
  const text = osuFile({ formatVersion, hitObjects: [`0,0,1000,2,0,${curve},1`] });
  return (parseBeatmap(text).hitObjects[0] as SliderData | undefined)?.curve;
}

describe('the curves of format v128', () => {
  it.each(CURVES)('$name', ({ curve, length, at }) => {
    const path = pathOf(curve, 128);
    expect(path.length).toBeCloseTo(length, 2);
    at.forEach(([x, y], index) => {
      const position = pathPositionAt(path, (index + 1) / at.length);
      expect(position.x).toBeCloseTo(x, 2);
      expect(position.y).toBeCloseTo(y, 2);
    });
  });

  it('are read as segments that each begin at their own first point', () => {
    expect(curveOf('L|B3|100:0|200:100|C|300:0', 128)).toEqual([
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
  });

  it('are dropped when a later segment has no point', () => {
    expect(curveOf('L|100:0|B', 128)).toBeUndefined();
  });

  it('stay one curve of the first type in the formats before', () => {
    expect(curveOf('B3|50:120|L|100:0', 14)).toEqual([
      {
        type: 'B',
        points: [
          { x: 50, y: 120 },
          { x: 100, y: 0 },
        ],
      },
    ]);
    // Three points on a line make a straight one, and other counts than three a bezier.
    expect(pathOf('P|60:60|120:120', 14).points).toHaveLength(3);
    expect(pathOf('P|100:0|100:100|200:100', 14)).toEqual(pathOf('B|100:0|100:100|200:100', 14));
  });
});
