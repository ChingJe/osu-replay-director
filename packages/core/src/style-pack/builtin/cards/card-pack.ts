/**
 * Writes a card's style pack from what is particular to the card: its look (`CardTokens`), its
 * parameters, and a function that draws its nodes with the parts. What every card shares is done
 * here: the pack's scene timing (the card enters by itself and fades out), the exit that slides
 * the card to the left, the variables of the entrances and of the tests (`Motions`, `Tests`),
 * the settle time worked out from the entrances, and a root group that centres the card
 * vertically on what is drawn of it.
 */

import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { builtinManifest } from '../shared.ts';
import { Motions } from './motion.ts';
import type { PartContext } from './parts/common.ts';
import { Tests } from './tests.ts';
import type { CardTokens } from './tokens.ts';

/** The frame every card is drawn in. */
export const FRAME = { width: 1920, height: 1080 } as const;

/** How long a card takes to fade out, and how far it slides to the left while it does. */
const EXIT_MS = 400;
const EXIT_SLIDE = -60;

export interface CardPackSpec {
  readonly tokens: CardTokens;
  readonly type: StylePackManifest['type'];
  /** The kind of card (`playerCard`): the first part of the pack's id. */
  readonly kind: string;
  readonly description: string;
  readonly params: readonly StyleParam[];
  /** The length the card is made for, ms. */
  readonly natural: number;
  /** The card's nodes, in the coordinates of the frame. */
  readonly nodes: (context: PartContext) => StyleNode[];
  /** The root group centres the card vertically on what is drawn (false: it stays where it is). */
  readonly centred: boolean;
}

/** The pack of a card in the look of `spec.tokens`. */
export function cardPack(spec: CardPackSpec): StylePackManifest {
  const motions = new Motions();
  const tests = new Tests();
  const context: PartContext = { tokens: spec.tokens, motions, tests };
  const children = spec.nodes(context);
  return builtinManifest({
    styleId: `${spec.kind}.${spec.tokens.id}`,
    type: spec.type,
    name: spec.tokens.name,
    description: spec.description,
    box: { width: FRAME.width, height: FRAME.height },
    place: { x: 0, y: 0 },
    scene: {
      natural: spec.natural,
      settle: motions.settle,
      in: 0,
      out: EXIT_MS,
      background: { ...spec.tokens.background },
    },
    params: [...spec.params],
    vars: { ...motions.vars, ...tests.vars },
    keyframes: { exit: { '100%': { translate: [EXIT_SLIDE, 0] } } },
    root: [
      {
        type: 'group',
        id: 'card',
        x: 0,
        y: 0,
        width: FRAME.width,
        height: FRAME.height,
        ...(spec.centred ? { centerY: true } : {}),
        animations: [
          { keyframes: 'exit', on: 'scene.exit', duration: EXIT_MS, easing: 'out-cubic' },
        ],
        children,
      },
    ],
  });
}
