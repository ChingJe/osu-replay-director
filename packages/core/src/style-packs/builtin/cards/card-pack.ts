/**
 * Writes a card's style pack from what is particular to the card: its look (`CardTokens`), its
 * parameters, and a function that draws its nodes with the parts. What every card shares is done
 * here: the pack's scene timing (the card enters by itself and fades out), the exit that slides
 * the card to the left (see `fadesInPlace`), the variables of the entrances and tests (`Motions`, `Tests`),
 * the settle time worked out from the entrances, and a root group that centres the card
 * vertically on what is drawn of it.
 */

import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { REFERENCE_FRAMES } from '../../../styles/reference-frame.ts';
import { builtinManifest } from '../shared.ts';
import { Motions } from './motion.ts';
import type { PartContext } from './parts/common.ts';
import { Tests } from './tests.ts';
import type { CardTokens } from './token-types.ts';

/** How long a card takes to fade out, and how far it slides to the left while it does. */
const EXIT_MS = 400;
const EXIT_SLIDE = -60;

export interface CardPackSpec {
  readonly tokens: CardTokens;
  readonly type: StylePackManifest['type'];
  /** The kind of card (`playerCard`): the first part of the pack's id. */
  readonly kind: string;
  /** Made for vertical videos (`builtin:results.arc-vertical`). */
  readonly vertical?: true;
  readonly description: string;
  readonly params: readonly StyleParam[];
  /** The length the card is made for, ms. */
  readonly natural: number;
  /** The card's nodes, in the coordinates of the frame. */
  readonly nodes: (context: PartContext) => StyleNode[];
  /** The root group centres the card vertically on what is drawn (false: it stays where it is). */
  readonly centred: boolean;
}

/** The beatmap card of a vertical video hands over to the elements under it: it does not move. */
export const fadesInPlace = (type: StylePackManifest['type'], vertical: boolean): boolean =>
  type === 'beatmapCard' && vertical;

/** The pack of a card in the look of `spec.tokens`. */
export function cardPack(spec: CardPackSpec): StylePackManifest {
  const motions = new Motions();
  const tests = new Tests();
  const context: PartContext = { tokens: spec.tokens, motions, tests };
  const children = spec.nodes(context);
  const frame = REFERENCE_FRAMES[spec.vertical === true ? 'vertical' : 'horizontal'];
  const { id, name } = spec.tokens;
  const stays = fadesInPlace(spec.type, spec.vertical === true);
  return builtinManifest({
    styleId: `${spec.kind}.${id}${spec.vertical === true ? '-vertical' : ''}`,
    type: spec.type,
    name: spec.vertical === true ? `${name}: Vertical` : name,
    description: spec.description,
    ...(spec.vertical === true ? { orientation: 'vertical' } : {}),
    box: { width: frame.width, height: frame.height },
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
    ...(stays ? {} : { keyframes: { exit: { '100%': { translate: [EXIT_SLIDE, 0] } } } }),
    root: [
      {
        type: 'group',
        id: 'card',
        x: 0,
        y: 0,
        width: frame.width,
        height: frame.height,
        ...(spec.centred ? { centerY: true } : {}),
        ...(stays
          ? {}
          : {
              animations: [
                { keyframes: 'exit', on: 'scene.exit', duration: EXIT_MS, easing: 'out-cubic' },
              ],
            }),
        children,
      },
    ],
  });
}
