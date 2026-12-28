/**
 * The frame plan the studio draws and previews from: what `framePlanAt` needs of the project now
 * (the time line, the play's facts, the boxes the renderer draws), and the plan of a video time.
 */

import type { LayoutRect, PackCursor } from '@ord/core';
import {
  clipCursorAt,
  cursorShiftAt,
  framePlanAt,
  knownFactsOf,
  placementOf,
} from '@ord/core/edit';
import type { FramePlan, PlaysFacts } from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { assetsVersion } from '../../assets/asset-catalogue.ts';
import { playfieldOf } from '../../geometry/layer-place.ts';
import { pickTargets } from '../monitor/monitor-pick.ts';
import type { PickTarget } from '../monitor/monitor-pick.ts';
import type { PlayMoment } from '../../render/types.ts';
import type { StudioState } from '../../project/studio-state.ts';

export interface PlanSourceConfig {
  readonly state: StudioState;
  readonly facts: PlaysFacts;
  frameMs(): number;
  /** The boxes of the looks as drawn now (by look key, and the playfield's under `playfield`), reference pixels. */
  boxes(): ReadonlyMap<string, LayoutRect>;
}

export class PlanSource {
  private readonly config: PlanSourceConfig;
  /** The last plan made, and what it was made from: asked again for the same, it is not made again. */
  private cached: {
    key: readonly unknown[];
    plan: FramePlan | null;
    targets?: PickTarget[];
  } | null = null;
  /** What was last logged of a plan that failed: one line for each distinct failure. */
  private failure: string | null = null;

  constructor(config: PlanSourceConfig) {
    this.config = config;
  }

  /** The boxes of what is drawn (`PlanInput.resolvedRects`). */
  private resolvedRects(): Map<string, LayoutRect> {
    return new Map(this.config.boxes());
  }

  /**
   * What the plan of `ms` is made from: the project's parts it reads, the library's files, the
   * frame length, and the boxes drawn (their numbers: the renderer makes a new map each time).
   */
  private keyOf(ms: number, resolved: ReadonlyMap<string, LayoutRect>): unknown[] {
    const { state, facts } = this.config;
    const boxes: unknown[] = [];
    for (const [id, box] of resolved) boxes.push(id, box.x, box.y, box.width, box.height);
    // The cursor's path is replaced when Auto's cursor changes, with the same facts otherwise.
    const cursors = [facts.first, ...facts.others.map((other) => other.facts)].map(
      (of) => of.cursor,
    );
    return [state.timeline, assetsVersion(), this.config.frameMs(), ms, ...cursors, ...boxes];
  }

  /** The plan of `ms`, made once for the same project, files, boxes and time. */
  private planned(ms: number): NonNullable<PlanSource['cached']> {
    const key = this.keyOf(ms, this.resolvedRects());
    const known = this.cached;
    if (
      known !== null &&
      known.key.length === key.length &&
      known.key.every((v, i) => v === key[i])
    ) {
      return known;
    }
    this.cached = { key, plan: this.make(ms) };
    if (this.cached.plan !== null) this.failure = null;
    return this.cached;
  }

  /** What a click can pick in the frame at video time `ms`, front to back (none when it cannot be planned). */
  targetsAt(ms: number): PickTarget[] {
    const entry = this.planned(ms);
    if (entry.plan === null) return [];
    const { state } = this.config;
    entry.targets ??= pickTargets({
      plan: entry.plan,
      timeline: state.timeline,
      resolvedRects: this.resolvedRects(),
    });
    return entry.targets;
  }

  /** The plan of video time `ms`; null when the time line cannot be drawn there. */
  at(ms: number): FramePlan | null {
    return this.planned(ms).plan;
  }

  /** Where a background that follows the cursor is at video time `ms`, -1 to 1 each way. */
  shiftAt(ms: number): { x: number; y: number } {
    if (this.at(ms) === null) return { x: 0, y: 0 };
    return cursorShiftAt(this.config.state.timeline, this.config.facts, ms);
  }

  /** What the clip `clipId` reads of the cursor at video time `ms`; none of a play the player has no facts of. */
  cursorAt(clipId: string, ms: number): PackCursor | null {
    const { state, facts } = this.config;
    return clipCursorAt(state.timeline, { of: (play) => knownFactsOf(facts, play) }, clipId, ms);
  }

  playfieldAt({ clip, at }: PlayMoment): LayoutRect | null {
    const placement = placementOf(clip, this.config.state.timeline.clockRate, at);
    return playfieldOf(placement, this.resolvedRects());
  }

  private make(ms: number): FramePlan | null {
    const { state, facts } = this.config;
    try {
      return framePlanAt(
        {
          timeline: state.timeline,
          facts,
          frameMs: this.config.frameMs(),
          offline: new Map<string, string>(),
          styles: currentStyles(),
          resolvedRects: this.resolvedRects(),
        },
        ms,
        ms,
      );
    } catch (error) {
      // The same failure is asked again at every pointer move and frame: said once.
      const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      if (text !== this.failure) console.error('The frame cannot be planned:', error);
      this.failure = text;
      return null;
    }
  }
}
