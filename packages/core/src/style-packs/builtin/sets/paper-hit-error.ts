/**
 * The hit error module on a plate of paper: the tree the bands bar draws, with its plate, header,
 * marks, mean and counts redrawn in the set's ink (the numbers are `HitErrorPaper`).
 */

import type { StyleNode } from '../../types.ts';
import { find as requireNode, printing } from '../paper-tree.ts';
import { paperLabel, paperNumber, paperPlate } from './paper.ts';
import type { SetTokens } from './token-types.ts';
import type { HitErrorPaper } from './paper-token-types.ts';

const UR_TEXT = "{hitError.unstableRate == null ? '—' : fixed(hitError.unstableRate, 2)}";

/** The unstable rate's label and number: the label on the number's baseline. */
function urParts(
  tokens: SetTokens,
  shape: HitErrorPaper,
  id: string,
  at: { readonly value: number; readonly label: number },
): StyleNode[] {
  return [
    paperLabel(tokens, shape.urLabelSize, { id: `${id}-label`, text: 'UR', y: at.label }),
    paperNumber(tokens, {
      id: `${id}-value`,
      text: UR_TEXT,
      y: at.value,
      size: shape.urValueSize,
      tabular: true,
    }),
  ];
}

/** A count cell's contents: its name on a plate in the judgement's colour, and its number. */
function countParts(
  tokens: SetTokens,
  shape: HitErrorPaper,
  spec: { id: 'ok' | 'meh' | 'miss' | 'break'; name: string; colour: string; value: string },
): StyleNode[] {
  const { count } = shape;
  const room = count.labelRoom[spec.id];
  return [
    {
      ...paperLabel(tokens, count.labelSize, {
        id: `${spec.id}-label`,
        text: spec.name,
        y: tokens.hitError.countY + count.labelDrop,
        colour: 'theme.text',
        maxWidth: room,
        shrink: 'both',
        fitsSpacing: true,
      }),
      plate: { fill: spec.colour, padding: [3, 1] },
    },
    paperNumber(tokens, {
      id: `${spec.id}-value`,
      text: `{${spec.value}}`,
      y: tokens.hitError.countY,
      size: count.valueSize,
      tabular: true,
      maxWidth: `var(--cellWidth) - 6 - ${room}`,
      shrink: 'both',
    }),
  ];
}

/** `known`, the root of the bands module, redrawn on paper; the nodes of the tree are changed in place. */
export function paperHitError(tokens: SetTokens, shape: HitErrorPaper, known: StyleNode): void {
  printing('the hit error pack', () => print(tokens, shape, known));
}

function print(tokens: SetTokens, shape: HitErrorPaper, known: StyleNode): void {
  const tree = [known];
  const { padding } = tokens.hitError;
  const panel = requireNode(tree, 'panel');
  const ur = requireNode(tree, 'ur');
  panel.children = [
    paperPlate(tokens, 'plate', {
      width: `box.width - ${shape.off}`,
      height: `box.height - ${shape.off}`,
      off: shape.off,
    }),
    { ...ur, x: padding, children: urParts(tokens, shape, 'ur', shape.ur.panel) },
    {
      ...paperLabel(tokens, shape.meanSize, {
        id: 'mean',
        visible: 'var(--average) and hitError.average != null',
        text: "{(hitError.average >= 0 ? '+' : '') + fixed(hitError.average, 1)} ms",
        x: `box.width - ${shape.off} - ${padding}`,
        y: shape.meanY,
        align: 'right',
      }),
      uppercase: false,
    },
  ];
  requireNode(tree, 'ur-free').children = urParts(tokens, shape, 'ur-free', shape.ur.free);
  const mark = requireNode(tree, 'marks').item as StyleNode;
  mark.fill = 'theme.text';
  const tick = requireNode(tree, 'mean-tick');
  delete tick.width;
  delete tick.height;
  Object.assign(tick, {
    type: 'polygon',
    x: `var(--x0) + var(--half) * (1 + clamp((hitError.average ?? 0) / hitWindow.meh, -1, 1)) - ${shape.meanTick.width / 2}`,
    y: `var(--barY) - ${shape.meanTick.lift}`,
    points: [
      [0, 0],
      [shape.meanTick.width, 0],
      [shape.meanTick.width / 2, shape.meanTick.height],
    ],
    fill: 'theme.accent',
  });
  const cells: {
    id: 'ok' | 'meh' | 'miss' | 'break';
    name: string;
    colour: string;
    value: string;
  }[] = [
    { id: 'ok', name: '100', colour: 'theme.judgement.ok', value: 'count.ok' },
    { id: 'meh', name: '50', colour: 'theme.judgement.meh', value: 'count.meh' },
    { id: 'miss', name: 'Miss', colour: 'theme.judgement.miss', value: 'count.miss' },
    { id: 'break', name: 'SB', colour: shape.neutral, value: 'count.sliderBreak' },
  ];
  for (const cell of cells) {
    requireNode(tree, cell.id).children = countParts(tokens, shape, cell);
  }
  for (const id of ['divider-1', 'divider-2', 'divider-3']) {
    Object.assign(requireNode(tree, id), {
      y: shape.count.rule.y,
      height: shape.count.rule.height,
      width: 1,
      fill: shape.count.rule.colour,
    });
  }
}
