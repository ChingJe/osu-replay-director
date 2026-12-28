import type { FollowFrame } from './follow.ts';
import type {
  EvalScope,
  Evaluator,
  MoveTables,
  PackCursor,
  PointsMemos,
  ScopeSide,
} from './scope.ts';
import type { SideName } from '../sided-names.ts';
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
  box = { width: 0, height: 0 };
  time = 0;
  glideTime: number | undefined = undefined;
  play: PackPlayData | null = null;
  item: Item | null = null;
  index = 0;
  count = 0;
  slot = 0;
  event: Item | null = null;
  follow: FollowFrame | null = null;
  ends: EvalScope['ends'] = null;
  cursor: PackCursor | null = null;
  sides: Readonly<Record<SideName, ScopeSide>> | null = null;
  work = 0;
  variableWork = 0;
  readonly moveTables: MoveTables = new Map();
  readonly pointsMemos: PointsMemos = new Map();
  readonly #vars: ReadonlyMap<string, Evaluator>;
  readonly #cache = new Map<string, Value>();
  readonly #working = new Set<string>();

  constructor(vars: ReadonlyMap<string, Evaluator>) {
    this.#vars = vars;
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
    // A variable never reads the item or the event it is used in. It is worked out once a frame,
    // wherever it is first read, so what it reads counts towards the frame, never a polygon.
    const { item, index, count, event, work } = this;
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
      this.variableWork += this.work - work;
      this.work = work;
    }
    this.#cache.set(name, value);
    return value;
  }
}
