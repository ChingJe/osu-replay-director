/**
 * The views of a beatmap's objects as a renderer shows them: each hit object has a view while it is
 * on screen, taken from a pool when it appears and given back when it is gone, and the follow
 * points between objects the same. One of these belongs to one renderer (one skin).
 */

import type { HitObject } from '@ord/core';
import type { RenderContext } from './context.ts';
import { aliveRange, followPointLifetimes, isAlive, objectLifetimes } from './lifetime.ts';
import type { IndexRange, LifetimeWindows } from './lifetime.ts';
import { createObjectPlayState } from './types.ts';
import type { ObjectPlayState } from './types.ts';
import { CircleView } from './views/circle-view.ts';
import { FollowPointsView } from './views/follow-points-view.ts';
import type { ObjectView } from './views/object-view.ts';
import { SliderView } from './views/slider-view.ts';
import { SpinnerView } from './views/spinner-view.ts';

const BLANK_STATE: Readonly<ObjectPlayState> = Object.freeze(createObjectPlayState());

/** What the views need to know of the beatmap's difficulty: when an object appears and how long it stays. */
export interface ViewTiming {
  readonly preempt: number;
  readonly fadeIn: number;
  /** How long after its time an object stays (the last hit window). */
  readonly stays: number;
}

export class ObjectViews {
  private readonly context: RenderContext;
  private readonly objects: readonly HitObject[];
  private readonly objectWindows: LifetimeWindows;
  private readonly followWindows: LifetimeWindows;
  private readonly range: IndexRange = { lo: 0, hi: 0 };
  /** View of each hit object, null while it has none. */
  private readonly views: (ObjectView | null)[];
  private readonly activeObjects: number[] = [];
  private readonly circlePool: CircleView[] = [];
  private readonly sliderPool: SliderView[] = [];
  private readonly spinnerPool: SpinnerView[] = [];
  private readonly followViews: (FollowPointsView | null)[];
  private readonly activeFollows: number[] = [];
  private readonly followPool: FollowPointsView[] = [];

  constructor(context: RenderContext, objects: readonly HitObject[], timing: ViewTiming) {
    this.context = context;
    this.objects = objects;
    this.objectWindows = objectLifetimes(objects, timing.preempt, timing.stays);
    this.followWindows = followPointLifetimes(objects, timing.preempt, timing.fadeIn);
    this.views = new Array<ObjectView | null>(objects.length).fill(null);
    this.followViews = new Array<FollowPointsView | null>(this.followWindows.starts.length).fill(
      null,
    );
  }

  /** Makes the views on screen fit a frame size they are now drawn at (their textures are made for it). */
  rescale(): void {
    for (const index of this.activeObjects) this.views[index]!.rescale();
  }

  /** Gives every object that is on screen at `time` a view, and takes back the others. */
  sync(time: number): void {
    const windows = this.objectWindows;
    const active = this.activeObjects;

    for (let i = active.length - 1; i >= 0; i--) {
      const index = active[i]!;
      if (isAlive(windows, index, time)) continue;
      this.releaseView(index);
      active[i] = active[active.length - 1]!;
      active.pop();
    }

    const range = aliveRange(windows, time, this.range);
    for (let index = range.lo; index < range.hi; index++) {
      if (this.views[index] !== null || !isAlive(windows, index, time)) continue;
      this.views[index] = this.acquireView(this.objects[index]!);
      active.push(index);
    }
  }

  /** Brings the views on screen up to `states` at `time`; `shakes` says how much each object is shaken. */
  update(
    time: number,
    states: readonly ObjectPlayState[],
    shakes: (index: number) => number,
  ): void {
    const active = this.activeObjects;
    for (let i = 0; i < active.length; i++) {
      const index = active[i]!;
      this.views[index]!.update(time, states[index] ?? BLANK_STATE, shakes(index));
    }
  }

  private acquireView(object: HitObject): ObjectView {
    switch (object.kind) {
      case 'circle': {
        const view = this.circlePool.pop() ?? new CircleView(this.context);
        view.attach(object);
        return view;
      }
      case 'slider': {
        const view = this.sliderPool.pop() ?? new SliderView(this.context);
        view.attach(object);
        return view;
      }
      case 'spinner': {
        const view = this.spinnerPool.pop() ?? new SpinnerView(this.context);
        view.attach(object);
        return view;
      }
    }
  }

  private releaseView(index: number): void {
    const view = this.views[index];
    if (!view) return;
    this.views[index] = null;
    view.detach();
    if (view instanceof CircleView) this.circlePool.push(view);
    else if (view instanceof SliderView) this.sliderPool.push(view);
    else if (view instanceof SpinnerView) this.spinnerPool.push(view);
  }

  /** Gives every pair of objects whose follow points are on screen at `time` a view, and takes back the others. */
  syncFollowPoints(time: number): void {
    const windows = this.followWindows;
    const active = this.activeFollows;

    for (let i = active.length - 1; i >= 0; i--) {
      const index = active[i]!;
      if (isAlive(windows, index, time)) continue;
      const view = this.followViews[index]!;
      this.followViews[index] = null;
      view.detach();
      this.followPool.push(view);
      active[i] = active[active.length - 1]!;
      active.pop();
    }

    const range = aliveRange(windows, time, this.range);
    for (let index = range.lo; index < range.hi; index++) {
      if (this.followViews[index] !== null || !isAlive(windows, index, time)) continue;
      const view = this.followPool.pop() ?? new FollowPointsView(this.context);
      view.attach(this.objects[index]!, this.objects[index + 1]!, index);
      this.followViews[index] = view;
      active.push(index);
    }

    for (let i = 0; i < active.length; i++) this.followViews[active[i]!]!.update(time);
  }

  /** Releases every view, on screen or pooled. */
  destroy(): void {
    for (const index of this.activeObjects) {
      const view = this.views[index]!;
      view.detach();
      view.destroy();
    }
    this.activeObjects.length = 0;
    for (const pool of [this.circlePool, this.sliderPool, this.spinnerPool]) {
      for (const view of pool) view.destroy();
      pool.length = 0;
    }
    for (const index of this.activeFollows) {
      const view = this.followViews[index]!;
      view.detach();
      view.destroy();
    }
    this.activeFollows.length = 0;
    for (const view of this.followPool) view.destroy();
    this.followPool.length = 0;
  }
}
