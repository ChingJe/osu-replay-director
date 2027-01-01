/** What is written in the pp or score block of a side, whatever the look draws under it. */

import { PP_ONLY, SCORED, leads } from '../../sets/pair/compare-vars.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import { CLEAR, onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { num } from '../expr.ts';
import { cardText } from '../parts/index.ts';
import type { CardTextSpec, PartContext } from '../parts/index.ts';
import { APART, countedDifference, LEVEL, playFailed } from './compared.ts';
import { centredRow, HALF_CAPITAL, shadowOf } from './parts.ts';
import type { FigureSpec } from './style.ts';

/** How strong the pp or score of a play that failed is: it stopped. */
const STOPPED = 0.55;

/** The colours of the writing, and how it stands on what the look draws under it. */
export interface FigureInks {
  readonly ink: string;
  /** The unit. */
  readonly soft: string;
  /** The pp beside a score. */
  readonly sub: string;
  /** The difference. */
  readonly lead: string;
  /** What the figure's line keeps clear of each side of its box, px. */
  readonly keep?: number;
  /** The words of a fail, where the miss colour does not read. */
  readonly fail?: string;
  /** True where the writing is on the accent, which has no shadow of the look's under it. */
  readonly onAccent?: string;
  /** The size the baseline is kept at, where the two figures differ in size. */
  readonly baselineSize?: string;
  /** The difference in the display font, as the look sets it apart. */
  readonly leadFont?: 'display';
  /** A slanted plate of its own under the difference, and how far it reaches past the text. */
  readonly leadPlate?: {
    readonly fill: string;
    readonly slant: number;
    readonly side: number;
    /** A second ink over the first. */
    readonly over?: string;
    /** The plate stands level with the middle of the number, and clear of what closes the figure's. */
    readonly level?: true;
  };
}

/** The difference on two inks, one printed over the other. */
function printedChip(
  node: StyleNode,
  before: number,
  pad: number,
  [under, over]: readonly [string, string],
): StyleNode {
  const id = String(node.id);
  const ink = (name: string, fill: string, blend?: 'multiply'): StyleNode => ({
    type: 'rect',
    id: `${id}-${name}`,
    width: '100%',
    height: '100%',
    fill,
    opacity: node.opacity as string,
    ...(blend === undefined ? {} : { blend }),
  });
  return {
    type: 'group',
    id: `${id}-at`,
    visible: String(node.visible),
    hug: true,
    padding: [0, 0, 0, before],
    children: [
      {
        type: 'group',
        id: `${id}-print`,
        hug: true,
        padding: [0, pad, 0, pad],
        children: [ink('ink', under), ink('second-ink', over, 'multiply'), node],
      },
    ],
  };
}

/** The figure, its unit, the difference and what stands under them, in a box of the spec. */
export function figureContent(
  context: PartContext,
  side: Side,
  at: FigureSpec,
  inks: FigureInks,
): StyleNode[] {
  const { width, height, smallSize } = at;
  const { tests, motions } = context;
  const out = playFailed(side);
  const figure = `var(--${side}Figure)`;
  const size = tests.named(
    'size',
    `${out} ? min(${num(height * 0.54)}, ${at.size}) : ${SCORED} ? min(${num(height * 0.52)}, ${at.size}) : ${at.size}`,
  );
  const middle = `(${out} ? ${num(height * 0.34)} : ${SCORED} ? ${num(height * 0.31)} : ${num(height / 2 + 2)})`;
  const baseline = `${middle} + ${inks.baselineSize ?? size} * ${HALF_CAPITAL}`;
  const { onAccent } = inks;
  const text = (spec: Omit<CardTextSpec, 'valign'>): StyleNode => {
    const node = cardText(context, { ...spec, valign: 'baseline' });
    if (onAccent === undefined) return node;
    return {
      ...node,
      onChip: onAccent,
      ...shadowOf(node, (colour) => `${onAccent} ? ${CLEAR} : ${colour}`),
    };
  };
  const stopped = `${out} ? ${STOPPED} : 1`;
  const saysTie = side === 'right' && at.tieApart !== true;
  const ownDifference = saysTie ? `(${leads(side)} or ${LEVEL})` : leads(side);
  const counted =
    at.withDifference === true
      ? countedDifference(tests, motions.progress(at.counting))
      : undefined;
  const difference = (id: string, when: string, y: number | string, big: string): StyleNode[] => {
    if (counted === undefined) return [];
    const written = text({
      id,
      visible: `${APART} and ${when} and ${ownDifference}`,
      text: counted.text,
      y,
      size: big,
      weight: 900,
      colour: inks.lead,
      font: inks.leadFont ?? 'numbers',
      extra: { opacity: counted.opacity },
    });
    return [written];
  };
  /** The difference in a group of its own: with room before it, and inside the look's plate. */
  const apart = (node: StyleNode, before: number): StyleNode => {
    const { leadPlate } = inks;
    const pad = leadPlate?.side ?? 0;
    if (leadPlate?.over !== undefined) {
      return printedChip(onChip(node), before, pad, [leadPlate.fill, leadPlate.over]);
    }
    return {
      type: 'group',
      id: `${String(node.id)}-at`,
      visible: String(node.visible),
      hug: true,
      padding: [0, pad, 0, before + pad],
      children: [
        leadPlate === undefined
          ? node
          : {
              ...node,
              plate: {
                fill: leadPlate.fill,
                radius: 0,
                padding: [leadPlate.side, 0],
                slant: leadPlate.slant,
              },
            },
      ],
    };
  };
  const level = inks.leadPlate?.over !== undefined || inks.leadPlate?.level === true;
  const room = width - 2 * (inks.keep ?? 18);
  const small = {
    y: Math.round(height * (level ? 0.75 : 0.8) + smallSize * HALF_CAPITAL),
    size: smallSize,
  };
  const besideSize = `max(${smallSize}, ${size} * 0.46)`;
  const beside = difference(
    'figure-lead',
    PP_ONLY,
    level ? `${middle} + (${besideSize}) * ${HALF_CAPITAL}` : baseline,
    besideSize,
  );
  const under = difference('score-lead', SCORED, small.y, String(smallSize + 2));
  return [
    centredRow('figure-row', { width, height, room, gap: 8 }, [
      text({
        id: 'figure',
        text: `{${figure} == null ? '—' : countUp(thousands(${figure}), ${motions.progress(at.counting)})}`,
        y: baseline,
        size,
        weight: 900,
        colour: inks.ink,
        font: 'numbers',
        extra: { opacity: stopped },
      }),
      text({
        id: 'figure-unit',
        visible: `${PP_ONLY} and ${figure} != null`,
        text: 'pp',
        y: baseline,
        size: `max(${smallSize}, ${size} * 0.42)`,
        weight: 800,
        colour: inks.soft,
        font: 'numbers',
        extra: { opacity: stopped },
      }),
      ...beside.map((node) => apart(node, 14)),
    ]),
    centredRow('under-figure', { width, height, room, gap: 26 }, [
      text({
        id: 'failed',
        visible: out,
        text: `Failed {${side}.play.failedAt.text}`,
        ...small,
        weight: 800,
        colour: inks.fail ?? 'theme.judgement.miss',
      }),
      text({
        id: 'figure-pp',
        visible: `${SCORED} and not (${out}) and ${side}.pp != null`,
        text: `{thousands(round(${side}.pp))}pp`,
        ...small,
        weight: 800,
        colour: inks.sub,
        font: 'numbers',
      }),
      ...(inks.leadPlate === undefined ? under : under.map((node) => apart(node, 0))),
    ]),
  ];
}
