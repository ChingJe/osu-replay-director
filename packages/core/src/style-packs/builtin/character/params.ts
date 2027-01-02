/** The colour rows of the characters; the desk has the same ones whoever sits at it. */

import type { StyleParam } from '../../types.ts';

export const colourRow = (
  key: string,
  label: string,
  fallback: string,
  group: string,
): StyleParam => ({ key, kind: 'colour', label, default: fallback, group });

export const DESK_ROWS: readonly StyleParam[] = [
  colourRow('desk', 'Desk', '#465163', 'Desk'),
  colourRow('tablet', 'Tablet', '#222833', 'Desk'),
  colourRow('keys', 'Keys', '#c4ced9', 'Desk'),
  colourRow('pressed', 'Pressed key', '#ff7a3d', 'Desk'),
  colourRow('pen', 'Pen', '#ff7a3d', 'Desk'),
];
