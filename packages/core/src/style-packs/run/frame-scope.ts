import type { FontId, FontRole } from '../../theme/theme.ts';
import type { FollowFrame } from './follow.ts';
import type { EvalScope, Evaluator, MoveTables } from './scope.ts';
import type { PackPlayData } from './play-data.ts';
import type { Item, Value } from './values.ts';

/**
 * The scope a pack's frames are evaluated in. The renderer fills its fields for each frame
 * (`beginFrame`, then the values, the time, the box); the variables of the pack are worked out
 * on first use in the frame and kept until the next.
 */
export class FrameScope implements EvalScope {
  values: Map<string, Value> = new Map();
  params: ReadonlyMap<string, Value> = new Map();
  theme: ReadonlyMap<string, Value> = new Map();
  /** The fonts of the theme's roles: always given, null where there is no theme to name them. */
  readonly fonts: Readonly<Record<FontRole, FontId>> | null;
  box = { width: 0, height: 0 };
  time = 0;
  play: PackPlayData | null = null;
  item: Item | null = null;
  index = 0;
  count = 0;
  slot = 0;
  event: Item | null = null;
  follow: FollowFrame | null = null;
  ends: EvalScope['ends'] = null;
  readonly moveTables: MoveTables = new Map();
  readonly #vars: ReadonlyMap<string, Evaluator>;
  readonly #cache = new Map<string, Value>();
  readonly #working = new Set<string>();

  constructor(
    vars: ReadonlyMap<string, Evaluator>,
    fonts: Readonly<Record<FontRole, FontId>> | null,
  ) {
    this.#vars = vars;
    this.fonts = fonts;
  }

  /** Forgets the variables of the last frame. */
  beginFrame(): void {
    this.#cache.clear();
  }

  variable(name: string): Value {
    if (this.#cache.has(name)) return this.#cache.get(name)!;
    const evaluate = this.#vars.get(name);
    // A variable that reads itself (the validator refuses it) is null rather than a loop.
    if (evaluate === undefined || this.#working.has(name)) return null;
    this.#working.add(name);
    // A variable never reads the item or the event it is used in.
    const { item, index, count, event } = this;
    this.item = null;
    this.event = null;
    let value: Value;
    try {
      value = evaluate(this);
    } finally {
      this.#working.delete(name);
      this.item = item;
      this.index = index;
      this.count = count;
      this.event = event;
    }
    this.#cache.set(name, value);
    return value;
  }
}
