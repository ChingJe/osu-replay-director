/**
 * How a movement of a card's way out is written: keyframes started by `scene.exit` that run only
 * while the card's `exit` parameter names the way out they belong to.
 */

import type { StyleKeyframes, StyleNode } from '../../../types.ts';
import { num } from '../expr.ts';
import type { CardKind } from './card-parts.ts';

/** The parameter that says how a card leaves, and its value that fades it out. */
export const EXIT_KEY = 'exit';
export const FADE = 'fade';

/** One way out of a look, besides `fade`. */
export interface CardExit {
  readonly value: string;
  readonly label: string;
  /** How long its movements take, ms. */
  readonly ms: number;
  readonly write: (scene: ExitScene) => void;
}

/** The ways out of a look: the first is what a new card takes. */
export type CardExits = readonly [CardExit, CardExit];

/** The easings of the movements, as an animation writes them. */
const EASINGS = {
  linear: 'linear',
  'in-quad': 'in-quad',
  'in-cubic': 'cubic-bezier(0.32, 0, 0.67, 0)',
  'in-out-cubic': 'cubic-bezier(0.65, 0, 0.35, 1)',
  'out-cubic': 'out-cubic',
  'ease-in-out': 'ease-in-out',
} as const;

export type Target = Readonly<Record<string, unknown>>;

/** When a movement starts after `scene.exit` and how long it takes, ms. */
export interface Step {
  readonly at?: number;
  readonly ms: number;
  readonly ease?: keyof typeof EASINGS;
  /** Where the node goes on to from there, by the time the card is out. */
  readonly andThen?: Target;
}

/** What a way out is written on: the card's own nodes, and how to move them. */
export interface ExitScene {
  readonly kind: CardKind;
  readonly card: StyleNode;
  /** Takes `node` to `target`, where it stays; nothing for no node. */
  readonly move: (node: StyleNode | null, target: Target, step: Step) => void;
  /**
   * Makes `node` clear once the movements are over. What has left the frame still shows round a
   * card drawn smaller than it.
   */
  readonly vanish: (node: StyleNode) => void;
}

/** A 30 fps video's last frame is this long before the end: nothing may be left in it. */
const LAST_FRAME_MS = 34;

/** A way out lasts at least this long, so that its end holds until the clip is over. */
const HOLD_PER_PERCENT_MS = 20;

/** How long what has left goes clear over, ms, when there is that long after the movements. */
const VANISH_MS = 30;

export class ExitWriter {
  readonly keyframes: Record<string, StyleKeyframes> = {};
  readonly #names = new Map<string, string>();

  /** The mover of the way out `value`, whose movements are over `total` ms after `scene.exit`. */
  mover(value: string, total: number): ExitScene['move'] {
    return (node, target, { at = 0, ms, ease = 'in-cubic', andThen }) => {
      if (node === null) return;
      const length = Math.min(ms, total - LAST_FRAME_MS - at);
      // A keyframe stands at a whole percentage, so the duration is what makes `length` one.
      const percent = Math.max(1, Math.floor(length / HOLD_PER_PERCENT_MS));
      const duration = (length * 100) / percent;
      const after =
        andThen === undefined
          ? {}
          : { [`${Math.floor(((total - at) * 100) / duration)}%`]: andThen };
      const animation = {
        keyframes: this.#set({ [`${percent}%`]: target, ...after, '100%': andThen ?? target }),
        on: 'scene.exit',
        duration: `var(--${EXIT_KEY}) == '${value}' ? ${num(duration)} : 0`,
        ...(at > 0 ? { delay: at } : {}),
        easing: EASINGS[ease],
      };
      node.animations = [...((node.animations as unknown[] | undefined) ?? []), animation];
    };
  }

  /** Makes a node clear when the movements of `value`, `ms` long, are over; see `mover`. */
  vanisher(value: string, ms: number, total: number): ExitScene['vanish'] {
    const move = this.mover(value, total);
    const end = Math.min(ms, total - LAST_FRAME_MS);
    const room = total - LAST_FRAME_MS - end;
    const fade = room > 0 ? Math.min(VANISH_MS, room) : 1;
    const at = room > 0 ? end : end - fade;
    return (node) => move(node, { opacity: 0 }, { at, ms: fade, ease: 'linear' });
  }

  #set(frames: StyleKeyframes): string {
    const key = JSON.stringify(frames);
    let name = this.#names.get(key);
    if (name === undefined) {
      name = `out${this.#names.size}`;
      this.#names.set(key, name);
      this.keyframes[name] = frames;
    }
    return name;
  }
}

/**
 * The `translate` of `node` moved on by (`dx`, `dy`) px from where it stands; a string is an
 * expression that needs no brackets as a term of a sum.
 */
export function moved(
  node: StyleNode,
  dx: number | string,
  dy: number | string,
): [unknown, unknown] {
  const [x, y] = (node.translate as [unknown, unknown] | undefined) ?? [0, 0];
  const add = (value: unknown, by: number | string): unknown => {
    if (by === 0) return value;
    if (value === 0) return by;
    if (typeof value === 'number' && typeof by === 'number') return value + by;
    return `(${String(value)}) + ${typeof by === 'number' ? num(by) : by}`;
  };
  return [add(x, dx), add(y, dy)];
}
