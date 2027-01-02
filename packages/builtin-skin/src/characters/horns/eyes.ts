/** Her eyes, in the pieces that move apart: the white, the iris that follows the cursor, the lids. */

import { corner, curve, loop, squircle } from '../drawing/points.ts';
import type { Knot, Point } from '../drawing/points.ts';
import { border, leaf, penCurve, penLine } from '../drawing/lines.ts';
import { after, moved, scaled, turned } from '../drawing/matrix.ts';
import { cutTo, fill, fillAll, group, solid } from '../drawing/tree.ts';
import type { Blend, Drawing, Shape } from '../drawing/tree.ts';
import { EYE_LINE, GAZE, MIDDLE } from './head.ts';
import { IRIS } from './tones.ts';

interface Eye {
  readonly centre: Point;
  readonly width: number;
  readonly height: number;
  /** The shapes below have their outer corner to the right; the right eye is their mirror image. */
  readonly flip: 1 | -1;
  readonly tilt: number;
}

const EYES: readonly Eye[] = [
  { centre: [MIDDLE + GAZE - 122, EYE_LINE], width: 128, height: 158, flip: -1, tilt: 3 },
  { centre: [MIDDLE + GAZE + 124, EYE_LINE], width: 132, height: 158, flip: 1, tilt: -3 },
];

// Every shape is in shares of the eye's width and height, from its middle.
const OPEN: readonly Knot[] = [
  corner(-0.46, -0.08),
  [-0.34, -0.25],
  [-0.03, -0.31],
  [0.28, -0.24],
  corner(0.52, -0.02),
  [0.45, 0.24],
  [0.26, 0.45],
  [-0.02, 0.5],
  [-0.29, 0.42],
  [-0.43, 0.18],
];
const LID_EDGE: readonly Point[] = [
  [-0.6, -0.08],
  [-0.36, -0.25],
  [-0.03, -0.32],
  [0.28, -0.25],
  [0.6, 0],
];
const LASHES: readonly Knot[] = [
  corner(-0.62, -0.08),
  [-0.42, -0.26],
  [-0.08, -0.4],
  [0.26, -0.38],
  [0.5, -0.22],
  [0.64, -0.02],
  corner(0.7, 0.13),
  [0.54, 0.05],
  [0.42, -0.06],
  [0.24, -0.205],
  [-0.04, -0.27],
  [-0.36, -0.215],
];
interface Spike {
  readonly along: readonly Point[];
  readonly width: number;
}
const LASH_SPIKES: readonly Spike[] = [
  {
    along: [
      [0.3, -0.27],
      [0.5, -0.3],
      [0.68, -0.38],
    ],
    width: 0.11,
  },
  {
    along: [
      [0.46, -0.12],
      [0.66, -0.12],
      [0.82, -0.17],
    ],
    width: 0.1,
  },
];
const CREASE: readonly Point[] = [
  [-0.34, -0.42],
  [0, -0.53],
  [0.36, -0.47],
];
const LOWER_LASH: readonly Point[] = [
  [0.06, 0.53],
  [0.3, 0.46],
  [0.46, 0.27],
];
const SHUT: readonly Point[] = [
  [-0.56, 0.16],
  [-0.3, 0.3],
  [0.02, 0.34],
  [0.34, 0.27],
  [0.64, 0.1],
];
const SHUT_SPIKES: readonly Spike[] = [
  {
    along: [
      [0.3, 0.27],
      [0.5, 0.36],
      [0.64, 0.38],
    ],
    width: 0.1,
  },
  {
    along: [
      [0.46, 0.18],
      [0.64, 0.22],
      [0.8, 0.22],
    ],
    width: 0.09,
  },
];
const SHUT_CREASE: readonly Point[] = [
  [-0.26, 0.04],
  [0.03, 0.08],
  [0.34, 0.01],
];
const GLINT: readonly Point[] = [
  [-0.22, -0.13],
  [-0.03, -0.16],
  [0.02, -0.07],
  [-0.05, 0.04],
  [-0.2, 0.01],
];

const WHITE = solid('#fdfcff');
const CREASE_LINE = solid('#b4687a');

const sizedTo =
  ({ width, height }: Eye) =>
  <K extends Knot>(shape: readonly K[]): K[] =>
    shape.map(([x, y, ...turn]) => [x * width, y * height, ...turn] as unknown as K);

const inPlace = ({ centre, flip, tilt }: Eye, children: readonly Drawing[]): Drawing =>
  group(children, {
    move: after(after(moved(centre[0], centre[1]), turned(tilt)), scaled(flip, 1)),
  });

const openShape = (eye: Eye): Point[] => loop(sizedTo(eye)(OPEN), 4);

const eachEye = (draw: (eye: Eye) => readonly Drawing[]): Drawing[] =>
  EYES.map((eye) => inPlace(eye, draw(eye)));

/** What of the face is open. */
export const eyeHoles = (): Drawing[] => eachEye((eye) => [fill(openShape(eye), WHITE)]);

/** The white, a little larger than the opening so that no gap shows round it. */
export const eyeWhites = (): Drawing[] =>
  eachEye((eye) => {
    const blend: Blend = {
      from: [0, -eye.height * 0.5],
      to: [0, eye.height * 0.4],
      stops: [
        { at: 0, tone: solid('#b9a5c4') },
        { at: 0.4, tone: solid('#e6ddec') },
        { at: 0.6, tone: WHITE },
      ],
    };
    const open = openShape(eye);
    return [fillAll(border(open, 8), WHITE), fill(open, blend)];
  });

function iris({ width, height }: Eye): Drawing[] {
  const centre: Point = [-0.025 * width, 0.035 * height];
  const [rx, ry] = [0.405 * width, 0.47 * height];
  const at = (x: number, y: number): Point => [centre[0] + x * rx, centre[1] + y * ry];
  const round = (share: number, power: number, down = 0): Point[] =>
    squircle(at(0, down), [rx * share, ry * share], power);
  const whole = squircle(centre, [rx, ry], 2.35, 0.05);
  const inner = squircle(
    [centre[0], centre[1] + 0.004 * height],
    [rx * 0.93, ry * 0.96],
    2.35,
    0.05,
  );
  const glow = (down: number, radii: Point, stops: Blend['stops']): Shape =>
    fill(inner, { centre: at(0, down), radii: [rx * radii[0], ry * radii[1]], stops });
  /** The upper half is almost all dark, under a wavy edge. */
  const dark = loop(
    [
      at(-1.1, -1.1),
      at(1.1, -1.1),
      at(1.1, -0.3),
      at(0.5, -0.16),
      at(0, -0.34),
      at(-0.5, -0.16),
      at(-1.1, -0.3),
    ],
    4,
  );
  const crescent = [at(-0.66, 0.6), at(-0.4, 0.82), at(0, 0.9), at(0.4, 0.82), at(0.66, 0.6)];
  const ring = squircle(at(0, -0.02), [rx * 0.62, ry * 0.6], 2.1);
  return [
    cutTo(whole, [
      fill(whole, IRIS.rim),
      fill(inner, {
        from: at(0, -1),
        to: at(0, 1),
        stops: [
          { at: 0, tone: IRIS.upper },
          { at: 0.42, tone: IRIS.middle },
          { at: 0.75, tone: IRIS.base },
          { at: 1, tone: IRIS.foot },
        ],
      }),
      glow(
        0.28,
        [0.95, 0.5],
        [
          { at: 0, tone: IRIS.light, alpha: 0.95 },
          { at: 0.6, tone: IRIS.light, alpha: 0.55 },
          { at: 1, tone: IRIS.light, alpha: 0 },
        ],
      ),
      glow(
        0.74,
        [0.82, 0.4],
        [
          { at: 0, tone: IRIS.glow, alpha: 1 },
          { at: 0.5, tone: IRIS.glow, alpha: 0.8 },
          { at: 1, tone: IRIS.glow, alpha: 0 },
        ],
      ),
      group([fill(round(0.4, 2.1, -0.06), IRIS.pupil)], { blur: width * 0.02 }),
      group([fill(dark, IRIS.top)], { blur: width * 0.035, opacity: 0.9 }),
      group([fill(leaf(crescent, height * 0.045, 0.5), IRIS.crescent)], { opacity: 0.8 }),
      group([fillAll(border(ring, width * 0.03), IRIS.ring)], { opacity: 0.35 }),
    ]),
  ];
}

/** The light in both eyes is on the same side, so it is not mirrored with them. */
function glints({ centre, width, height }: Eye): Drawing[] {
  const at = ([x, y]: Point): Point => [centre[0] + x * width, centre[1] + y * height];
  const small = squircle(at([0.15, 0.22]), [0.05 * width, 0.035 * height], 2);
  return [
    fill(loop(GLINT.map(at)), solid('#ffffff')),
    group([fill(small, solid('#ffffff'))], { opacity: 0.85 }),
  ];
}

/** The irises looking straight ahead, whole: the face with its openings covers the rest. */
export const irises = (): Drawing[] =>
  EYES.flatMap((eye) => [inPlace(eye, iris(eye)), ...glints(eye)]);

/** The shadow of the upper lid on the eye. */
export const lidShadows = (): Drawing[] =>
  eachEye((eye) => {
    const sized = sizedTo(eye);
    const lower = LID_EDGE.map(([x, y]): Point => [x, y + 0.15]);
    const band = [...curve(sized(LID_EDGE), 4), ...curve(sized(lower), 4).reverse()];
    const shadow = group([fill(band, solid('#2c1636'))], { blur: eye.width * 0.03, opacity: 0.5 });
    return [cutTo(openShape(eye), [shadow])];
  });

const lashBlend = ({ width }: Eye): Blend => ({
  from: [-0.6 * width, 0],
  to: [0.75 * width, 0],
  stops: [
    { at: 0, tone: solid('#4c2038') },
    { at: 0.3, tone: solid('#25172a') },
    { at: 0.75, tone: solid('#231526') },
    { at: 1, tone: solid('#6d2a45') },
  ],
});

const spikes = (eye: Eye, all: readonly Spike[]): Drawing[] =>
  all.map(({ along, width }) =>
    fill(leaf(sizedTo(eye)(along), width * eye.width, 0.1), lashBlend(eye)),
  );

const THIN = { start: 0.4, end: 0.4, startTip: 0, endTip: 0 };

export const lashes = (): Drawing[] =>
  eachEye((eye) => {
    const sized = sizedTo(eye);
    const lower = { start: 0.5, end: 0.2, startTip: 0, endTip: 0.3 };
    return [
      fill(loop(sized(LASHES)), lashBlend(eye)),
      ...spikes(eye, LASH_SPIKES),
      fill(penCurve(sized(CREASE), eye.width * 0.026, THIN), CREASE_LINE),
      fill(penCurve(sized(LOWER_LASH), eye.width * 0.03, lower), solid('#7b3450')),
    ];
  });

export const shutEyes = (): Drawing[] =>
  eachEye((eye) => {
    const sized = sizedTo(eye);
    const look = { start: 0.35, end: 0.3, startTip: 0.25, endTip: 0.1 };
    return [
      fill(penLine(curve(sized(SHUT), 6), eye.width * 0.115, look), lashBlend(eye)),
      ...spikes(eye, SHUT_SPIKES),
      fill(penCurve(sized(SHUT_CREASE), eye.width * 0.026, THIN), CREASE_LINE),
    ];
  });
