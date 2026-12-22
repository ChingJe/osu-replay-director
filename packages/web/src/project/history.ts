/** How a list of states is undone and redone; each state has the label of the action that made it. */
export class EditHistory<T> {
  private readonly entries: { state: T; label: string }[];
  private index = 0;

  constructor(initial: T, label = 'Start') {
    this.entries = [{ state: initial, label }];
  }

  get current(): T {
    return this.entries[this.index]!.state;
  }

  /**
   * The step the history is at now, told by identity (it stays the same through `mapAll` and
   * `replaceCurrent`); unlike `undoStep` it names the first step too.
   */
  get step(): object {
    return this.entries[this.index]!;
  }

  /**
   * Replaces the state of `step` (an identity `step` gave) by `change` of it, wherever that step is
   * in the history; false when a `push` has dropped it since.
   */
  replaceStep(step: object, change: (state: T) => T): boolean {
    const entry = this.entries.find((candidate) => candidate === step);
    if (entry === undefined) return false;
    entry.state = change(entry.state);
    return true;
  }

  /** Whether `at` (the step it is at now, when not said) is `step` or was made after it; null once `step` is dropped. */
  isSince(step: object, at: object = this.step): boolean | null {
    const from = this.entries.findIndex((entry) => entry === step);
    return from < 0 ? null : this.entries.findIndex((entry) => entry === at) >= from;
  }

  /** Every state it holds, undone or not. */
  get states(): T[] {
    return this.entries.map((entry) => entry.state);
  }

  /** Replaces every state with `change` of it (a change that is no step of the history). */
  mapAll(change: (state: T, step: object) => T): void {
    for (const entry of this.entries) entry.state = change(entry.state, entry);
  }

  /** Replaces the current state, keeping the history around it (the state was made again for the same step). */
  replaceCurrent(state: T): void {
    this.entries[this.index]!.state = state;
  }

  /** The label of the action an undo would take back; null when there is none. */
  get undoLabel(): string | null {
    return this.index > 0 ? this.entries[this.index]!.label : null;
  }

  /**
   * The step an undo would take back, told by identity (labels repeat); null when there is none.
   * It stays the same through `mapAll`, and a `push` makes a new one.
   */
  get undoStep(): object | null {
    return this.index > 0 ? this.step : null;
  }

  /** The label of the action a redo would do again; null when there is none. */
  get redoLabel(): string | null {
    return this.entries[this.index + 1]?.label ?? null;
  }

  /** Records `state`, made by `label`; whatever was undone before is gone. */
  push(state: T, label: string): void {
    this.entries.splice(this.index + 1);
    this.entries.push({ state, label });
    this.index = this.entries.length - 1;
  }

  /** Steps back; returns the label of the action undone, or null. */
  undo(): string | null {
    const label = this.undoLabel;
    if (label !== null) this.index--;
    return label;
  }

  /** Steps on again; returns the label of the action redone, or null. */
  redo(): string | null {
    const label = this.redoLabel;
    if (label !== null) this.index++;
    return label;
  }
}
