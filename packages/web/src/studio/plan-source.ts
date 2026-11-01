/**
 * The frame plan the studio draws and previews from: what `framePlanAt` needs of the project now
 * (the time line, the play's facts, the layout's elements and their files, the boxes the renderer
 * draws), and the plan of a video time.
 */

import { jobElements } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { framePlanAt } from '@ord/core/edit';
import type { FramePlan, PlayFacts } from '@ord/core/edit';
import { knownAssets, layoutAssets } from '../assets/asset-catalogue.ts';
import type { StudioState } from './studio-state.ts';

export interface PlanSourceConfig {
  readonly state: StudioState;
  readonly facts: Readonly<PlayFacts>;
  frameMs(): number;
  /** The boxes of the elements as drawn now, reference pixels. */
  boxes(): ReadonlyMap<string, LayoutRect>;
}

export class PlanSource {
  private readonly config: PlanSourceConfig;

  constructor(config: PlanSourceConfig) {
    this.config = config;
  }

  /** The plan of video time `ms`; null when the time line cannot be drawn there. */
  at(ms: number): FramePlan | null {
    const { state, facts } = this.config;
    const layout = state.layout;
    const boxes = this.config.boxes();
    const resolved = new Map(boxes);
    const playfield = layout.elements.find((element) => element.type === 'playfield');
    const playfieldBox = playfield === undefined ? undefined : boxes.get(playfield.id);
    if (playfieldBox !== undefined) resolved.set('playfield', playfieldBox);
    try {
      return framePlanAt(
        {
          timeline: state.timeline,
          facts,
          preview: true,
          frameMs: this.config.frameMs(),
          elements: jobElements(layout, layoutAssets(layout, knownAssets())),
          offline: new Map<string, string>(),
          resolvedRects: resolved,
        },
        ms,
        ms,
      );
    } catch (error) {
      console.error('The frame cannot be planned:', error);
      return null;
    }
  }
}
