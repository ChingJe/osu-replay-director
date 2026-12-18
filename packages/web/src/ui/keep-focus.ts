/** What can take the focus in a panel, in the order of the page. */
const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]';

/** The fields typed in; a box to tick or a choice is a control like a button. */
const TYPED = 'input:not([type=checkbox]):not([type=radio]), textarea';

/**
 * The attributes that tell a control from the others of its panel, on it or on what holds it (the
 * row of a property, the header of a track): the control drawn in its place carries the same.
 */
const NAMING =
  /^data-(act|action|asset-pick|field|group|help|id|key-prop|layer|prop|row|segmented|select|switch|tab|track|value|thumb(-[a-z-]+)?)$/;

/** A control of the panel as drawn: its kind, and who it is when attributes name it. */
interface Control {
  readonly kind: string;
  readonly name: string | null;
}

/** The controls of `root` that can take the focus, in the order of the page. */
function controls(root: HTMLElement): { elements: HTMLElement[]; seen: Control[] } {
  const elements = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
  return { elements, seen: elements.map((element) => seen(element, root)) };
}

/** A control's tag and type, and the naming attributes from it up to `root`. */
function seen(element: HTMLElement, root: HTMLElement): Control {
  const kind = `${element.tagName}:${element.getAttribute('type') ?? ''}`;
  const names: string[] = [];
  for (let node: HTMLElement | null = element; node !== null && node !== root;) {
    for (const attribute of node.getAttributeNames().sort()) {
      if (NAMING.test(attribute)) names.push(`${attribute}=${node.getAttribute(attribute)}`);
    }
    node = node.parentElement;
  }
  return { kind, name: names.length === 0 ? null : JSON.stringify([kind, ...names]) };
}

/**
 * Where in `now` the control `at` of `was` is drawn again: the one named as it was, or, when no
 * attribute names it, the one in the same place of a drawing with as many controls, of the same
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

/**
 * Draws `root` again with `draw` and, when the drawing took the focus away from a control of it
 * (a button, a switch, a box, a list), gives the focus to the control drawn in its place. Leaving a
 * field with Tab commits it, and the redraw the commit causes would otherwise replace the control
 * the focus just went to: the focus fell to the page and the Enter that followed did nothing. A
 * field being typed in is left to the panel (the inspector gives its text to the field drawn in
 * its place), as is a focus that went elsewhere.
 */
export function keepingFocus(root: HTMLElement, draw: () => void): void {
  const before = document.activeElement as HTMLElement | null;
  if (before === null || before === root || !root.contains(before) || before.matches(TYPED)) {
    draw();
    return;
  }
  const was = controls(root);
  const at = was.elements.indexOf(before);
  draw();
  if (at < 0 || before.isConnected) return;
  const now = document.activeElement;
  if (now !== null && now !== document.body) return;
  const drawn = controls(root);
  const index = successorIndex(was.seen, at, drawn.seen);
  if (index !== undefined) drawn.elements[index]?.focus({ preventScroll: true });
}
