import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY, hitWindowVars, windowShare } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { setLabel, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './tokens.ts';

/** The padding of the panel, and the middle lines of its header and of the count row. */
const PADDING = 12;
const HEADER_Y = 14;
const COUNT_Y = 46;
/** What the neutral count (slider breaks) is written in. */
const NEUTRAL = '#c9ced4';

/** A cell of the count row: its name and its number in `colour`, centred in the cell. */
function countCell(
  tokens: SetTokens,
  index: number,
  spec: {
    readonly id: string;
    readonly label: string;
    readonly value: string;
    readonly colour: string;
    readonly visible?: string;
  },
): StyleNode {
  const { secondary, label } = tokens.ramp;
  return {
    type: 'group',
    id: spec.id,
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    x: `var(--x0) + ${index} * var(--cellWidth)`,
    width: 'var(--cellWidth)',
    layout: { direction: 'row', gap: 6, align: 'center' },
    children: [
      setLabel(tokens, {
        id: `${spec.id}-label`,
        text: spec.label,
        y: COUNT_Y + (secondary - label) * 0.22,
        colour: spec.colour,
      }),
      setText(tokens, {
        id: `${spec.id}-value`,
        text: `{${spec.value}}`,
        y: COUNT_Y,
        size: secondary,
        weight: 700,
        colour: spec.colour,
        tabular: true,
      }),
    ],
  };
}

/** A thin line between two cells of the count row; `width` is 2 before the neutral count. */
function divider(index: number, width: number, visible?: string): StyleNode {
  return {
    type: 'rect',
    id: `divider-${index}`,
    ...(visible === undefined ? {} : { visible }),
    x: `var(--x0) + ${index} * var(--cellWidth) - ${width / 2}`,
    y: COUNT_Y - 7,
    width,
    height: 14,
    fill: 'alpha(#ffffff, 0.18)',
  };
}

/** The unstable rate: its label and number side by side, from `x` or centred on it. */
function unstableRate(
  tokens: SetTokens,
  id: string,
  y: number,
  x: number,
  align: 'start' | 'center',
): StyleNode {
  const { label, secondary } = tokens.ramp;
  return {
    type: 'group',
    id,
    visible: 'var(--ur)',
    x,
    width: align === 'center' ? 'var(--bw)' : 'box.width',
    layout: { direction: 'row', gap: 8, align },
    children: [
      setLabel(tokens, { id: `${id}-label`, text: 'UR', y: y + (secondary - label) * 0.22 }),
      setText(tokens, {
        id: `${id}-value`,
        text: "{hitError.unstableRate == null ? '—' : fixed(hitError.unstableRate, 2)}",
        y,
        size: secondary,
        weight: 700,
        tabular: true,
      }),
    ],
  };
}

/**
 * Everything of the bottom centre in one module: the unstable rate and the mean error, a bar of
 * the hit windows with a tick for each recent hit and one for the mean, and the counts of 100s,
 * 50s, misses and slider breaks in their colours. With the panel on they stand on a plate under
 * the set's rule; with it off, on nothing, with the unstable rate above the bar.
 */
export function hitErrorSet(tokens: SetTokens): StylePackManifest {
  const { width, height } = boxAndPlace('hitError').box;
  const half = 'var(--half)';
  const barX = (share: string): string => `var(--x0) + ${half} * (1 + ${share})`;
  return setManifest(tokens, 'hitError', {
    description: 'The unstable rate, the hit error bar and the counts of 100s, 50s and misses.',
    ...boxAndPlace('hitError'),
    params: [
      { key: 'panel', kind: 'boolean', label: 'Panel', default: true },
      { key: 'ur', kind: 'boolean', label: 'Unstable rate', default: true },
      { key: 'average', kind: 'boolean', label: 'Mean error', default: true },
      { key: 'counts', kind: 'boolean', label: 'Counts', default: true },
      {
        key: 'sliderBreaks',
        kind: 'boolean',
        label: 'Slider breaks',
        default: true,
        enabledIf: 'var(--counts)',
      },
    ],
    vars: {
      // Where the bar starts and how wide it is: inside the panel's padding, or the box's width.
      x0: `var(--panel) ? ${PADDING} : 0`,
      bw: `var(--panel) ? ${width - 2 * PADDING} : ${width}`,
      half: 'var(--bw) / 2',
      barY: 'var(--panel) ? 28 : 24',
      barHeight: 'var(--panel) ? 6 : 8',
      cells: 'var(--sliderBreaks) ? 4 : 3',
      cellWidth: 'var(--bw) / var(--cells)',
      ...hitWindowVars('var(--half)'),
    },
    root: [
      {
        type: 'group',
        id: 'known',
        visible: READY,
        width: 'box.width',
        height: 'box.height',
        children: [
          {
            type: 'group',
            id: 'panel',
            visible: 'var(--panel)',
            width: 'box.width',
            height: 'box.height',
            children: [
              { type: 'rect', id: 'plate', width, height, fill: 'theme.surface' },
              { type: 'rect', id: 'rule', width, height: tokens.rule, fill: 'theme.accent' },
              unstableRate(tokens, 'ur', HEADER_Y, PADDING, 'start'),
              setLabel(tokens, {
                id: 'mean',
                visible: 'var(--average) and hitError.average != null',
                text: "{(hitError.average >= 0 ? '+' : '') + fixed(hitError.average, 1)} ms",
                x: width - PADDING,
                y: HEADER_Y + 1.5,
                align: 'right',
              }),
            ],
          },
          {
            ...unstableRate(tokens, 'ur-free', 10, 0, 'center'),
            visible: 'var(--ur) and not var(--panel)',
          },
          {
            type: 'rect',
            id: 'band-50',
            x: 'var(--x0)',
            y: 'var(--barY)',
            width: 'var(--bw)',
            height: 'var(--barHeight)',
            fill: 'theme.judgement.meh',
          },
          {
            type: 'rect',
            id: 'band-100',
            x: `var(--x0) + ${half} - var(--w100)`,
            y: 'var(--barY)',
            width: '2 * var(--w100)',
            height: 'var(--barHeight)',
            fill: 'theme.judgement.ok',
          },
          {
            type: 'rect',
            id: 'band-300',
            x: `var(--x0) + ${half} - var(--w300)`,
            y: 'var(--barY)',
            width: '2 * var(--w300)',
            height: 'var(--barHeight)',
            fill: 'theme.judgement.great',
          },
          {
            type: 'repeat',
            id: 'marks',
            each: 'hitError.marks',
            max: 50,
            item: {
              type: 'rect',
              x: `${barX(windowShare('item.offset'))} - 1`,
              y: 'var(--barY) - 2',
              width: 2,
              height: 'var(--barHeight) + 4',
              fill: '#ffffffcc',
              opacity: '1 - item.fade',
            },
          },
          {
            type: 'rect',
            id: 'mean-tick',
            visible: 'var(--average) and hitError.average != null',
            x: `${barX(windowShare('(hitError.average ?? 0)'))} - 1.5`,
            y: 'var(--barY) - 4',
            width: 3,
            height: 'var(--barHeight) + 8',
            fill: '#ffffff',
          },
          {
            type: 'group',
            id: 'counts',
            visible: 'var(--counts)',
            children: [
              divider(1, 1),
              divider(2, 1),
              divider(3, 2, 'var(--sliderBreaks)'),
              countCell(tokens, 0, {
                id: 'ok',
                label: '100',
                value: 'count.ok',
                colour: 'theme.judgement.ok',
              }),
              countCell(tokens, 1, {
                id: 'meh',
                label: '50',
                value: 'count.meh',
                colour: 'theme.judgement.meh',
              }),
              countCell(tokens, 2, {
                id: 'miss',
                label: 'Miss',
                value: 'count.miss',
                colour: 'theme.judgement.miss',
              }),
              countCell(tokens, 3, {
                id: 'break',
                label: 'SB',
                value: 'count.sliderBreak',
                colour: NEUTRAL,
                visible: 'var(--sliderBreaks)',
              }),
            ],
          },
        ],
      },
    ],
  });
}
