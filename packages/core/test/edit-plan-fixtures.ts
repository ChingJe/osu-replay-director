// Builders of plan inputs for the tests of `framePlanAt`.
import type { AssetRef } from '../src/asset-refs.ts';
import type { Animated, EditTimeline, Keyframe } from '../src/edit/edit-timeline.ts';
import { framePlanAt } from '../src/edit/frame-plan.ts';
import type { FramePlan, Layer, PlanInput } from '../src/edit/frame-plan.ts';
import type { LayoutRect } from '../src/layout/resolution.ts';
import { facts } from './edit-fixtures.ts';

export const FRAME = 1000 / 60;
/** A play from 0 to 100 s at rate 1. */
export const PLAY = facts({ start: 0, end: 100_000 });

/** A plan input for `timeline` with nothing missing and no elements unless given. */
export function input(timeline: EditTimeline, extra: Partial<PlanInput> = {}): PlanInput {
  return {
    timeline,
    facts: PLAY,
    frameMs: FRAME,
    preview: false,
    offline: new Map(),
    elements: new Map(),
    resolvedRects: new Map(),
    range: null,
    ...extra,
  };
}

/** The plan of the frame at `t`, drawn with no subframe offset. */
export function planAt(value: PlanInput, t: number): FramePlan {
  return framePlanAt(value, t, t);
}

export function layersAt(value: PlanInput, t: number): Layer[] {
  return planAt(value, t).layers;
}

export type LayerOf<K extends Layer['kind']> = Extract<Layer, { kind: K }>;

/** The layers of `kind`, narrowed. */
export function ofKind<K extends Layer['kind']>(layers: readonly Layer[], kind: K): LayerOf<K>[] {
  return layers.filter((layer): layer is LayerOf<K> => layer.kind === kind);
}

/** The kinds of the layers, to compare a plan's structure at a glance. */
export function kinds(layers: readonly Layer[]): string[] {
  return layers.map((layer) => layer.kind);
}

export const RECT: LayoutRect = { x: 0, y: 0, width: 100, height: 100 };

/** An animated number that runs linearly through `points` (clip or video time, value). */
export function ramp(points: [number, number][]): Animated<number> {
  const keys: Keyframe<number>[] = points.map(([at, value], index) => ({
    id: `k${index}`,
    at,
    value,
    curve: [0, 0, 1, 1],
  }));
  return { value: points[0]![1], keys };
}

export const PICTURE: AssetRef = { sha256: 'a'.repeat(64), type: 'png', name: 'pic.png' };
