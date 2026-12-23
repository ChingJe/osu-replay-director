/** What can take the focus in a panel, in the order of the page. */
const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]';

const TYPED = 'input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea';

// A slider dragged with the mouse, given the focus back, would keep the arrows from stepping frames.
const DRAGGED = 'input[type=range]:not(:focus-visible)';

/**
 * The attribute that tells a control from the others of its panel, set by the control itself (a
 * switch, a choice, a help button) or by what holds it (the row of a property, the header of a
 * track), to a value the control drawn in its place carries again. The control is named by the
 * values on it and on what holds it, up to the panel; controls named alike are told apart by
 * their order.
 */
const FOCUS_KEY = 'data-focus-key';

/** A control of the panel as drawn: its kind, and who it is when focus keys name it. */
interface Control {
  readonly kind: string;
  readonly name: string | null;
}

/** The controls of `root` that can take the focus, in the order of the page. */
function controls(root: HTMLElement): { elements: HTMLElement[]; seen: Control[] } {
  const elements = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
  return { elements, seen: elements.map((element) => seen(element, root)) };
}

/** The focus keys of `element` and of what holds it, up to `root`, nearest first. */
function keysOf(element: HTMLElement, root: HTMLElement): string[] {
  const keys: string[] = [];
  for (let node: HTMLElement | null = element; node !== null && node !== root;) {
    const key = node.getAttribute(FOCUS_KEY);
    if (key !== null) keys.push(key);
    node = node.parentElement;
  }
  return keys;
}

/** A control's tag and type, and the focus keys from it up to `root`. */
function seen(element: HTMLElement, root: HTMLElement): Control {
  const kind = `${element.tagName}:${element.getAttribute('type') ?? ''}`;
  const names = keysOf(element, root);
  return { kind, name: names.length === 0 ? null : JSON.stringify([kind, ...names]) };
}

/**
 * What holds `element` and has a focus key of its own, up to `root`, nearest first: each named
 * by its keys up to `root`.
 */
function holders(element: HTMLElement, root: HTMLElement): string[] {
  const names: string[] = [];
  for (
    let node = element.parentElement;
    node !== null && node !== root;
    node = node.parentElement
  ) {
    if (node.getAttribute(FOCUS_KEY) !== null) names.push(JSON.stringify(keysOf(node, root)));
  }
  return names;
}

/**
 * The first control that can take the focus of the nearest holder in `names` drawn again in
 * `root`, one of a kind; none when none is drawn again or the one found has no control.
 */
function firstOfHolder(root: HTMLElement, names: readonly string[]): HTMLElement | undefined {
  const keyed = [...root.querySelectorAll<HTMLElement>(`[${FOCUS_KEY}]`)];
  for (const name of names) {
    const found = keyed.filter((node) => JSON.stringify(keysOf(node, root)) === name);
    if (found.length !== 1) continue;
    return [...found[0]!.querySelectorAll<HTMLElement>(FOCUSABLE)].find(
      (control) => control.getAttribute('tabindex') !== '-1',
    );
  }
  return undefined;
}

/**
 * Where in `now` the control `at` of `was` is drawn again: the one named as it was, or, when no
 * focus key names it, the one in the same place of a drawing with as many controls, of the same
 * kind. None when it is gone or when the drawing gained or lost a control like it, as the same
 * place could then be another track's button.
 */
function successorIndex(
  was: readonly Control[],
  at: number,
  now: readonly Control[],
): number | undefined {
  const before = was[at];
  if (before === undefined) return undefined;
  if (before.name !== null) {
    const twins = was.flatMap((control, index) => (control.name === before.name ? [index] : []));
    const same = now.flatMap((control, index) => (control.name === before.name ? [index] : []));
    return same.length === twins.length ? same[twins.indexOf(at)] : undefined;
  }
  if (now.length !== was.length || now[at]?.kind !== before.kind) return undefined;
  return at;
}

/** How `keepingFocus` treats a field. */
interface KeepFocusOptions {
  /**
   * A field typed in is given the focus in the field drawn in its place too, as a control is;
   * otherwise it is left to the panel.
   */
  readonly fields?: boolean;
  /**
   * Where the focus goes when the control is not drawn again: `'none'`, the default, leaves it on
   * the page, as a guess could be another control; `'row'` gives it to the first control of the
   * nearest thing around it with a focus key that is drawn again (a row of the settings, whose
   * controls change with what it shows).
   */
  readonly fallback?: 'none' | 'row';
}

/**
 * Draws `root` again with `draw` and, when the drawing took the focus away from a control of it
 * (a button, a switch, a box, a list), gives the focus to the control drawn in its place. Leaving a
 * field with Tab commits it, and the redraw the commit causes would otherwise replace the control
 * the focus just went to: the focus fell to the page and the Enter that followed did nothing. A
 * field being typed in is left to the panel unless `options.fields` says otherwise (the inspector
 * gives its text to the field drawn in its place), as is a focus that went elsewhere.
 */
export function keepingFocus(
  root: HTMLElement,
  draw: () => void,
  options: KeepFocusOptions = {},
): void {
  const before = document.activeElement as HTMLElement | null;
  if (
    before === null ||
    before === root ||
    !root.contains(before) ||
    (options.fields !== true && before.matches(TYPED)) ||
    before.matches(DRAGGED)
  ) {
    draw();
    return;
  }
  const was = controls(root);
  const at = was.elements.indexOf(before);
  const around = options.fallback === 'row' ? holders(before, root) : [];
  const chosen =
    before.matches(TYPED) && String(document.getSelection()) === (before as HTMLInputElement).value;
  draw();
  if (at < 0) return;
  const now = document.activeElement;
  if (now !== null && now !== document.body) return;
  // Taken out of the page and put back as it was, which takes the focus from it as well.
  if (before.isConnected) {
    before.focus({ preventScroll: true });
    return;
  }
  const drawn = controls(root);
  const index = successorIndex(was.seen, at, drawn.seen);
  const next = index === undefined ? firstOfHolder(root, around) : drawn.elements[index];
  next?.focus({ preventScroll: true });
  // Text that was all selected, as Tab leaves it, is typed over in the field drawn again too.
  if (chosen && next?.matches(TYPED) === true) (next as HTMLInputElement).select();
}
