/**
 * What the commands of the trigger groups of one storyboard object come to once the moments at
 * which each group fires are known (see `fires.ts`): per property, the commands that stand after
 * every firing, and the loops that a firing ended. The value of a property at a time is read from
 * these in `timeline.ts`.
 */

/** The epoch of a kill that does not happen. */
export const NEVER = 0x7fffffff;

/**
 * The passes of the commands of a loop that firings ended, per command of one property's list:
 * the command's passes from `pass` on are gone once `epoch` firings of the property are done
 * (`NEVER` for a command whose passes stay).
 */
export interface LoopKills {
  readonly epoch: Int32Array;
  readonly pass: Int32Array;
}

/**
 * The firings that act on one property of an object, in order (an epoch is the number of them
 * done: epoch 0 is before the first), and what stands after each.
 *
 * The commands a firing adds are kept as nodes of a stack that is never changed, so every epoch
 * shares what is below its top: each node is a command (where it is in its group's packed list)
 * and the time its firing added it at; the node below is the one the stack held when it was added
 * and no command after it started earlier.
 */
export interface PropertyFires {
  /** The time of each firing, in order. */
  readonly times: Float64Array;
  /** The node on top after each firing; -1 for none. */
  readonly top: Int32Array;
  /**
   * The earliest start of a command added so far, after each firing: the object's own commands
   * that start after it were removed by the firing.
   */
  readonly cut: Float64Array;
  /** The start of each node's command (the firing's time added). */
  readonly nodeStart: Float64Array;
  readonly nodeParent: Int32Array;
  /** The packed numbers of the node's list, and where its command is in them. */
  readonly nodeData: readonly Float64Array[];
  readonly nodeAt: Int32Array;
  /** The time of the node's firing, which its command's times are counted from. */
  readonly nodeShift: Float64Array;
  /** Per loop of the object: the kills of this property's list (null: nothing killed). */
  readonly kills: readonly (LoopKills | null)[];
}

/** What every firing of one object did to its properties (null: the property is not touched). */
export interface ObjectFires {
  readonly properties: readonly (PropertyFires | null)[];
}
