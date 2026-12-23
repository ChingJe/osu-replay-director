/**
 * What stays selected when the rows shown are `shown`: only the keys in them, so that an action
 * never reaches a row the user cannot see (a file manager does the same when the view changes).
 */
export function selectionOfShown(
  selected: ReadonlySet<string>,
  shown: readonly { readonly key: string }[],
): Set<string> {
  const keys = new Set(shown.map((row) => row.key));
  return new Set([...selected].filter((key) => keys.has(key)));
}

/**
 * The keys from `anchor` to `key` among `keys` (the rows shown, in order), both included; just
 * `key` when the anchor is not among them (it was filtered out).
 */
export function rangeBetween(
  keys: readonly string[],
  anchor: string | null,
  key: string,
): string[] {
  const from = anchor === null ? -1 : keys.indexOf(anchor);
  const to = keys.indexOf(key);
  if (from < 0 || to < 0) return [key];
  return keys.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/**
 * The selection after a box that stands for `shownKeys` was clicked: all of them ticked, or, when
 * they all were, none of them. Other keys keep whatever they had.
 */
export function afterHeaderBox(
  selected: ReadonlySet<string>,
  shownKeys: readonly string[],
): Set<string> {
  const next = new Set(selected);
  if (shownKeys.every((key) => next.has(key))) for (const key of shownKeys) next.delete(key);
  else for (const key of shownKeys) next.add(key);
  return next;
}

/** The key still in `kept` nearest after the row `gone` (null: the last one lost), else before it. */
export function nearestKept(
  before: readonly string[],
  kept: ReadonlySet<string>,
  gone: string | null,
): string | undefined {
  const at = gone === null ? before.findLastIndex((key) => !kept.has(key)) : before.indexOf(gone);
  if (at < 0) return undefined;
  const isKept = (key: string): boolean => kept.has(key);
  return before.slice(at).find(isKept) ?? before.slice(0, at).findLast(isKept);
}

export interface PressModifiers {
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
}

export interface Press extends PressModifiers {
  /** Which press of a quick series this is: 2 for the second of a double click. */
  readonly detail: number;
}

export class ListSelection {
  #selected: ReadonlySet<string> = new Set();
  /** What the last plain press found, to bring back when it was the first of a double click. */
  #before: {
    readonly target: string;
    readonly selected: ReadonlySet<string>;
    readonly anchor: string | null;
  } | null = null;
  /** Where a Shift+click starts from. */
  #anchor: string | null = null;
  /** The row the last click or key landed on: what Space ticks. */
  #cursor: string | null = null;

  get cursor(): string | null {
    return this.#cursor;
  }

  get size(): number {
    return this.#selected.size;
  }

  has(key: string): boolean {
    return this.#selected.has(key);
  }

  /** The one key selected; null when there are none or several. */
  get single(): string | null {
    const [first] = this.#selected;
    return this.size === 1 ? first! : null;
  }

  clear(): void {
    this.#change([]);
  }

  only(key: string): void {
    this.#change([key]);
    this.#anchor = key;
    this.#cursor = key;
  }

  setAll(keys: Iterable<string>): void {
    this.#change(keys);
  }

  moveCursor(key: string): void {
    this.#cursor = key;
  }

  /** An arrow key went from the row `from` to the row `to`: Shift extends, Ctrl selects nothing. */
  step(
    from: string,
    to: string,
    keys: readonly string[],
    { shiftKey, ctrlKey }: PressModifiers,
  ): void {
    if (shiftKey) {
      if (!this.#extendsIn(keys)) this.#anchor = from;
      this.clear();
      this.#addRange(keys, to);
    } else if (ctrlKey) this.#cursor = to;
    else this.only(to);
  }

  /**
   * A press of the main button on the row `key`; `keys` are the rows shown, in order. Returns
   * whether a plain press left one row alone or none, in place of what was selected.
   */
  press(key: string, keys: readonly string[], { shiftKey, ctrlKey, detail }: Press): boolean {
    if (!shiftKey && !ctrlKey) return this.#pressPlain(key, key, [key], detail);
    if (shiftKey && this.#extendsIn(keys)) {
      if (!ctrlKey) this.clear();
      this.#addRange(keys, key);
    } else if (ctrlKey) this.toggle(key);
    else this.only(key);
    return false;
  }

  /** A plain press on the head of `keys`, which stands for its row `key` when that is taken alone. */
  pressHead(head: string, key: string, keys: readonly string[], detail: number): boolean {
    return this.#pressPlain(head, key, keys, detail);
  }

  /** A right-click on the row `key`: its menu acts on the selection, which it joins or replaces. */
  pressForMenu(key: string): void {
    if (this.#selected.has(key)) this.#cursor = key;
    else this.only(key);
  }

  toggle(key: string): void {
    this.tickAll([key]);
    this.#anchor = key;
    this.#cursor = key;
  }

  /** A click on the row's box: ticks or clears the row; with Shift, ticks the rows up to it. */
  tick(key: string, keys: readonly string[], shiftKey: boolean): void {
    if (shiftKey && this.#extendsIn(keys)) this.#addRange(keys, key);
    else this.toggle(key);
  }

  /** A click on the box that stands for the rows `keys` (all the rows shown, or a group's). */
  tickAll(keys: readonly string[]): void {
    this.#change(afterHeaderBox(this.#selected, keys));
  }

  keepShown(shown: readonly string[]): void {
    const rows = shown.map((key) => ({ key }));
    this.#selected = selectionOfShown(this.#selected, rows);
    if (this.#before !== null)
      this.#before = { ...this.#before, selected: selectionOfShown(this.#before.selected, rows) };
    if (this.#cursor !== null && !shown.includes(this.#cursor)) this.#cursor = null;
    if (this.#anchor !== null && !shown.includes(this.#anchor)) this.#anchor = null;
  }

  boxOf(keys: readonly string[]): { checked: boolean; indeterminate: boolean } {
    const ticked = keys.filter((key) => this.#selected.has(key)).length;
    return {
      checked: keys.length > 0 && ticked === keys.length,
      indeterminate: ticked > 0 && ticked < keys.length,
    };
  }

  #change(keys: Iterable<string>): void {
    this.#selected = new Set(keys);
    this.#before = null;
  }

  #pressPlain(target: string, key: string, keys: readonly string[], detail: number): boolean {
    if (detail > 1 && this.#before?.target === target) {
      this.#selected = this.#before.selected;
      this.#anchor = this.#before.anchor;
      this.#cursor = key;
      return this.size < 2;
    }
    const before = { target, selected: this.#selected, anchor: this.#anchor };
    const alone = this.size < 2;
    if (alone) this.only(key);
    else {
      this.tickAll(keys);
      this.#anchor = key;
      this.#cursor = key;
    }
    this.#before = before;
    return alone;
  }

  #extendsIn(keys: readonly string[]): boolean {
    return this.#anchor !== null && keys.includes(this.#anchor);
  }

  #addRange(keys: readonly string[], key: string): void {
    this.#change([...this.#selected, ...rangeBetween(keys, this.#anchor, key)]);
    this.#cursor = key;
  }
}
