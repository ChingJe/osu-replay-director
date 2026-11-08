/**
 * The frame plan the studio draws and previews from: what `framePlanAt` needs of the project now
 * (the time line, the play's facts, the layout's elements and their files, the boxes the renderer
 * draws), and the plan of a video time.
 */

import { jobElements } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { effectiveTransition, framePlanAt, groupPivot } from '@ord/core/edit';
import type { EffectiveTransition, FramePlan, PlayFacts } from '@ord/core/edit';
import { assetsVersion, knownAssets, layoutAssets } from '../assets/asset-catalogue.ts';
import { playfieldOfPlan } from '../geometry/layer-place.ts';
import type { FollowedCard } from '../geometry/layer-place.ts';
import { pickTargets } from './monitor/monitor-pick.ts';
import type { PickTarget, Point } from './monitor/monitor-pick.ts';
import type { StudioState } from '../project/studio-state.ts';
import { elementNames } from './timeline/labels.ts';

export interface PlanSourceConfig {
  readonly state: StudioState;
  readonly facts: Readonly<PlayFacts>;
  frameMs(): number;
  /** The boxes of the elements as drawn now, reference pixels. */
  boxes(): ReadonlyMap<string, LayoutRect>;
  /** How much of a card shows at an instant (the fade of the elements that follow it). */
  cardFade(card: FollowedCard): number;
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

  /**
   * What the plan of `ms` is made from: the project's parts it reads, the library's files, the
   * frame length, and the boxes drawn (their numbers: the renderer makes a new map each time).
   */
  private keyOf(ms: number, resolved: ReadonlyMap<string, LayoutRect>): unknown[] {
    const { state } = this.config;
    const boxes: unknown[] = [];
    for (const [id, box] of resolved) boxes.push(id, box.x, box.y, box.width, box.height);
    return [
      state.timeline,
      state.layout,
      state.project.scenes,
      assetsVersion(),
      this.config.frameMs(),
      ms,
      ...boxes,
    ];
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
      names: elementNames(state.layout),
      resolvedRects: this.resolvedRects(),
      cardFade: (card) => this.config.cardFade(card),
    });
    return entry.targets;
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
    return this.planned(ms).plan;
  }

  /** Where the frame at video time `ms` puts the playfield (`playfieldOfPlan`); null where the layout's place stands. */
  playfieldAt(ms: number): LayoutRect | null {
    const plan = this.planned(ms).plan;
    return plan === null ? null : playfieldOfPlan(plan, this.resolvedRects());
  }

  /** The transitions into the clip `id` and out of it (into the clip after it): null for none. */
  joinsAround(id: string): { into: EffectiveTransition | null; out: EffectiveTransition | null } {
    const { state, facts } = this.config;
    const context = { facts, frameMs: this.config.frameMs() };
    const track = state.timeline.video.find((entry) => entry.clips.some((clip) => clip.id === id));
    const next = track?.clips[(track?.clips.findIndex((clip) => clip.id === id) ?? -2) + 1];
    return {
      into: effectiveTransition(state.timeline, id, context),
      out: next === undefined ? null : effectiveTransition(state.timeline, next.id, context),
    };
  }

  private make(ms: number): FramePlan | null {
    const { state, facts } = this.config;
    const layout = state.layout;
    try {
      return framePlanAt(
        {
          timeline: state.timeline,
          facts,
          preview: true,
          frameMs: this.config.frameMs(),
          elements: jobElements(layout, layoutAssets(layout, knownAssets())),
          offline: new Map<string, string>(),
          resolvedRects: this.resolvedRects(),
          range: null,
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
