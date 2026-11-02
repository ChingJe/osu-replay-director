/**
 * The frame plan the studio draws and previews from: what `framePlanAt` needs of the project now
 * (the time line, the play's facts, the layout's elements and their files, the boxes the renderer
 * draws), and the plan of a video time.
 */

import { jobElements } from '@ord/core';
import type { LayoutRect, SceneKind } from '@ord/core';
import { framePlanAt, groupPivot } from '@ord/core/edit';
import type { FramePlan, PlayFacts } from '@ord/core/edit';
import { knownAssets, layoutAssets } from '../assets/asset-catalogue.ts';
import { pickTargets } from './monitor-pick.ts';
import type { PickTarget, Point } from './monitor-pick.ts';
import type { StudioState } from './studio-state.ts';
import { elementNames } from './timeline/labels.ts';

export interface PlanSourceConfig {
  readonly state: StudioState;
  readonly facts: Readonly<PlayFacts>;
  frameMs(): number;
  /** The boxes of the elements as drawn now, reference pixels. */
  boxes(): ReadonlyMap<string, LayoutRect>;
  /** How much of a card shows at an instant (the fade of the elements that follow it). */
  cardFade(card: { scene: SceneKind; sceneTime: number; sceneDuration: number }): number;
}

export class PlanSource {
  private readonly config: PlanSourceConfig;

  constructor(config: PlanSourceConfig) {
    this.config = config;
  }

  /** The boxes of what is drawn, and the playfield's under its own name (`PlanInput.resolvedRects`). */
  private resolvedRects(): Map<string, LayoutRect> {
    const boxes = this.config.boxes();
    const resolved = new Map(boxes);
    const playfield = this.config.state.layout.elements.find(
      (element) => element.type === 'playfield',
    );
    const playfieldBox = playfield === undefined ? undefined : boxes.get(playfield.id);
    if (playfieldBox !== undefined) resolved.set('playfield', playfieldBox);
    return resolved;
  }

  /** What a click can pick in the frame at video time `ms`, front to back (none when it cannot be planned). */
  targetsAt(ms: number): PickTarget[] {
    const plan = this.at(ms);
    if (plan === null) return [];
    const { state } = this.config;
    return pickTargets({
      plan,
      timeline: state.timeline,
      names: elementNames(state.layout),
      resolvedRects: this.resolvedRects(),
      cardFade: (card) => this.config.cardFade(card),
    });
  }

  /** The pivot of the video group `id` at video time `ms`; null when it cannot be worked out. */
  pivotAt(id: string, ms: number): Point | null {
    try {
      const [x, y] = groupPivot(
        this.config.state.timeline,
        id,
        ms,
        this.resolvedRects(),
        this.config.frameMs(),
      );
      return { x, y };
    } catch {
      return null;
    }
  }

  /** The plan of video time `ms`; null when the time line cannot be drawn there. */
  at(ms: number): FramePlan | null {
    const { state, facts } = this.config;
    const layout = state.layout;
    const resolved = this.resolvedRects();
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
