/**
 * The "Media offline" cards the monitor draws at the playhead: for each element whose picture or
 * video the library lost and that shows in the frame, its box, turn and the file's name.
 */

import type { LayoutRect } from '@ord/core';
import { assetName, hasAsset } from '../assets/asset-catalogue.ts';
import { offlineAt } from './media-status.ts';
import type { StudioState } from './studio-state.ts';
import { elementNames } from './timeline/labels.ts';

/** What the monitor draws a card from. */
export interface OfflineCard {
  readonly box: LayoutRect;
  readonly rotation: number;
  readonly name: string;
}

/** The cards at video time `time`; `boxes` are the elements' boxes as drawn (reference pixels). */
export function offlineCards(
  state: StudioState,
  boxes: ReadonlyMap<string, LayoutRect>,
  time: number,
): OfflineCard[] {
  const elements = elementNames(state.layout);
  return offlineAt(
    state.timeline,
    elements,
    { has: hasAsset, name: assetName, lengths: new Map() },
    time,
  ).flatMap(({ elementId, name }) => {
    const element = elements.get(elementId);
    const box = boxes.get(elementId) ?? element?.rect ?? null;
    return element === undefined || box === null ? [] : [{ box, rotation: element.rotation, name }];
  });
}
