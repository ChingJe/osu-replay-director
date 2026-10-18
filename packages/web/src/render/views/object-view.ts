import type { HitObject } from '@ord/core';
import type { ObjectPlayState } from '../types.ts';

/**
 * Display objects of one hit object. Views are pooled: `attach` binds a view
 * to an object and puts it on screen, `detach` takes it off again and frees
 * per-object GPU resources, after which it can be attached to another object.
 */
export interface ObjectView<T extends HitObject = HitObject> {
  attach(object: T): void;
  /**
   * Draws the object's state at `time`.
   * @param shakeTime When the object was last told to shake, -Infinity if never.
   */
  update(time: number, state: ObjectPlayState, shakeTime: number): void;
  /** Rebuilds resolution-dependent resources after the view size changed. */
  rescale(): void;
  detach(): void;
  /** Destroys the view for good. Must be detached. */
  destroy(): void;
}
