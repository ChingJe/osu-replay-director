/** The colour rows of the characters; the desk has the same ones whoever sits at it. */

import type { StyleParam } from '../../types.ts';
import { DEVICE_ROW, WITH_MOUSE, WITH_TABLET } from './device.ts';

export const colourRow = (
  key: string,
  label: string,
  fallback: string,
  group: string,
): StyleParam => ({ key, kind: 'colour', label, default: fallback, group });

export const DESK_ROWS: readonly StyleParam[] = [
  colourRow('desk', 'Desk', '#465163', 'Desk'),
  DEVICE_ROW,
  { ...colourRow('tablet', 'Tablet', '#222833', 'Desk'), enabledIf: WITH_TABLET },
  { ...colourRow('pad', 'Mouse pad', '#222833', 'Desk'), enabledIf: WITH_MOUSE },
  colourRow('keys', 'Keys', '#c4ced9', 'Desk'),
  colourRow('pressed', 'Pressed key', '#ff7a3d', 'Desk'),
  { ...colourRow('pen', 'Pen', '#ff7a3d', 'Desk'), enabledIf: WITH_TABLET },
  { ...colourRow('mouse', 'Mouse', '#c4ced9', 'Desk'), enabledIf: WITH_MOUSE },
];
