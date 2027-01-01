/**
 * Writes a card's style pack from its look (`CardTokens`), its parameters and its nodes: the scene
 * timing, the ways out, the variables of entrances and tests, and the root group that centres it.
 */

import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import { REFERENCE_FRAMES } from '../../../styles/reference-frame.ts';
import { builtinManifest } from '../shared.ts';
import type { CardKind } from './exits/card-parts.ts';
import { leavesBy, writeExits } from './exits/index.ts';
import { FADE } from './exits/writer.ts';
import { Motions } from './motion.ts';
import type { PartContext } from './parts/common.ts';
import { Tests } from './tests.ts';
import type { CardTokens } from './token-types.ts';

/** How long a card takes to fade out, and how far it slides to the left while it does. */
const FADE_MS = 400;
const FADE_SLIDE = -60;

/** How long before the end a card is out by a way other than the fade: a join fades over it. */
const OUT_EARLY_MS: Readonly<Record<string, number>> = { beatmapCard: 300, results: 600 };

function exitKind(spec: CardPackSpec): CardKind {
  if (spec.type === 'results') return spec.vertical === true ? 'vertical-results' : 'results';
  return spec.type === 'beatmapCard' ? 'beatmap' : 'player';
}

/** What a card's id and name say besides its look: that it is of two plays, or for vertical videos. */
function variantOf({ plays, vertical }: CardPackSpec): { suffix: string; words: string } {
  if (plays === undefined) {
    return vertical === true
      ? { suffix: '-vertical', words: ': Vertical' }
      : { suffix: '', words: '' };
  }
  return vertical === true
    ? { suffix: '-pair-vertical', words: ': Two plays, vertical' }
    : { suffix: '-pair', words: ': Two plays' };
}

export interface CardPackSpec {
  readonly tokens: CardTokens;
  readonly type: StylePackManifest['type'];
  /** The kind of card (`playerCard`): the first part of the pack's id. */
  readonly kind: string;
  /** Made for vertical videos (`builtin:results.arc-vertical`). */
  readonly vertical?: true;
  /** Of two plays side by side (`builtin:results.arc-pair`). */
  readonly plays?: 2;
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
  const frame = REFERENCE_FRAMES[spec.vertical === true ? 'vertical' : 'horizontal'];
  const { id, name } = spec.tokens;
  const variant = variantOf(spec);
  // A vertical beatmap card fades where it stands: the elements under it come in as it goes.
  const stays = spec.vertical === true && spec.type === 'beatmapCard';
  const card: StyleNode = {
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
            {
              keyframes: 'exit',
              on: 'scene.exit',
              duration: `${leavesBy(FADE)} ? ${FADE_MS} : 0`,
              easing: 'out-cubic',
            },
          ],
        }),
    // Parts may hand out one node object in two places, and each takes movements of its own.
    children: JSON.parse(JSON.stringify(children)) as StyleNode[],
  };
  const exits = stays
    ? null
    : writeExits(spec.tokens.exits, exitKind(spec), card, {
        fadeMs: FADE_MS,
        early: OUT_EARLY_MS[spec.type] ?? 0,
      });
  return builtinManifest({
    styleId: `${spec.kind}.${id}${variant.suffix}`,
    type: spec.type,
    name: `${name}${variant.words}`,
    description: spec.description,
    ...(spec.vertical === true ? { orientation: 'vertical' } : {}),
    ...(spec.plays === undefined ? {} : { plays: spec.plays }),
    box: { width: frame.width, height: frame.height },
    place: { x: 0, y: 0 },
    scene: {
      natural: spec.natural,
      settle: motions.settle,
      in: 0,
      ...(exits === null ? { out: FADE_MS } : exits.scene),
      background: { ...spec.tokens.background },
    },
    params: [...spec.params, ...(exits === null ? [] : [exits.param])],
    vars: { ...motions.vars, ...tests.vars },
    ...(exits === null
      ? {}
      : {
          keyframes: {
            exit: { '100%': { translate: [FADE_SLIDE, 0] } },
            ...exits.keyframes,
          },
        }),
    root: [card],
  });
}
