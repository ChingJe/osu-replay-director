/** The pictures of Horns, all on one canvas: the style lays them over each other and tints them. */

import { blurred } from '../drawing/canvas.ts';
import type { Drawing } from '../drawing/tree.ts';
import { FIXED, behind, fixedLayer, layersOf, over, pixelsOf, sharesOf } from '../separate.ts';
import type { Layer, Size } from '../separate.ts';
import { body } from './body.ts';
import { eyeHoles, eyeWhites, irises, lashes, lidShadows, shutEyes } from './eyes.ts';
import { face } from './face.ts';
import { hairBack, hairFall } from './hair-back.ts';
import { hairFront } from './hair-front.ts';
import { horns } from './horn.ts';

const DRAWING = { width: 1400, height: 1600 } as const;
/** How far the lids reach past the eyes: drawn small, the edge of an eye is this much wider. */
const LID_MARGIN = 10;

const HAIR_BACK = [
  'inside',
  'insideShade',
  'insideDeep',
  'insideLine',
  'hair',
  'hairShade',
  'hairLine',
];
const BODY = ['inside', 'jacket', 'jacketShade', 'jacketLine'];
const FRONT = [
  'inside',
  'insideShade',
  'insideDeep',
  'insideLine',
  'horns',
  'hornShade',
  'hornLine',
  'hair',
  'hairShade',
  'hairLine',
  'hairLight',
];

const together = (a: Float32Array, b: Float32Array): Float32Array =>
  a.map((value, i) => value + b[i]! * (1 - value));

/** The light edge round the whole head that parts dark hair from a dark background. */
function rim(head: Float32Array, { width, height, scale }: Size): Layer {
  const spread = blurred(head, { left: 0, top: 0, width, height }, 3.4 * scale);
  return { colour: null, alpha: spread.map((a) => Math.max(0, Math.min(1, a * 9 - 0.55))) };
}

/** `alpha` with its edge moved out by `steps` pixels. */
function grown(alpha: Float32Array, width: number, steps: number): Float32Array {
  let found = alpha;
  for (let step = 0; step < steps; step++) {
    const from = found;
    found = from.map((value, i) =>
      Math.max(
        value,
        from[i - 1] ?? 0,
        from[i + 1] ?? 0,
        from[i - width] ?? 0,
        from[i + width] ?? 0,
      ),
    );
  }
  return found;
}

/** The pictures by name, `width` pixels wide each: straight RGBA. */
export function hornsPictures(width: number): {
  readonly size: Size;
  readonly pictures: Map<string, Uint8Array>;
} {
  const scale = width / DRAWING.width;
  const size: Size = { width, height: Math.round(DRAWING.height * scale), scale };
  const drawn = (drawing: readonly Drawing[], channels: readonly string[] = []) =>
    sharesOf(drawing, channels, size);
  const pictures = new Map<string, Uint8Array>();
  const keep = (name: string, layer: Layer): void => {
    pictures.set(name, pixelsOf(layer));
  };
  const keepAll = (part: string, layers: ReadonlyMap<string, Layer>): void => {
    for (const [name, layer] of layers) {
      keep(`${part}-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, layer);
    }
  };

  const behindHead = drawn(hairBack(), HAIR_BACK);
  const foreground = drawn(hairFront(), FRONT);
  const bothHorns = drawn(horns(), FRONT);
  const head = [behindHead.alpha, bothHorns.alpha, foreground.alpha];
  keep('rim', rim(head.reduce(together), size));
  keepAll('back', layersOf(behindHead, HAIR_BACK));
  keepAll('body', layersOf(drawn(body(), BODY), [FIXED, ...BODY]));

  const skin = drawn(face());
  const holes = drawn(eyeHoles()).alpha;
  keep('eye-white', fixedLayer(drawn(eyeWhites())));
  keepAll('iris', layersOf(drawn(irises(), ['eyes']), ['eyes', FIXED]));
  keep('face', fixedLayer(over(behind(skin, holes), drawn(lidShadows()))));
  keep('lashes', fixedLayer(drawn(lashes())));
  const lids = grown(holes, width, Math.round(LID_MARGIN * scale)).map((a) => 1 - a);
  keep('shut', fixedLayer(over(behind(skin, lids), drawn(shutEyes()))));
  const front = layersOf(
    over(behind(over(drawn(hairFall(), FRONT), bothHorns), skin.alpha), foreground),
    FRONT,
  );
  // The side hair shows none of its soft shadow: all of it lies under the hair in front.
  front.delete('insideShade');
  keepAll('front', front);
  return { size, pictures };
}
