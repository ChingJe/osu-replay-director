/** Keeping the mark of a refused entry on its field when a panel is drawn again. */

const nameOf = (field: HTMLElement): string | null =>
  field.getAttribute('data-field') ?? field.getAttribute('data-thumb-manual');

/** What the fields under an element were last drawn of. */
const drawnOf = new WeakMap<Element, string>();

const unmark = (event: Event): void => {
  (event.target as Element).removeAttribute('aria-invalid');
};

/**
 * Draws `root` again with `draw` and marks as refused (`aria-invalid`) each field that was, when
 * the field drawn in its place shows the same value and hint. `selection` names what the fields are of:
 * after another one, which has fields of the same names, nothing is marked. From the first
 * drawing on, typing in a field takes its mark off.
 */
export function keepingInvalid(root: HTMLElement, selection: string, draw: () => void): void {
  const marked =
    drawnOf.get(root) === selection
      ? [...root.querySelectorAll<HTMLInputElement>('input[aria-invalid="true"]')]
      : [];
  if (!drawnOf.has(root)) root.addEventListener('input', unmark);
  drawnOf.set(root, selection);
  draw();
  if (marked.length === 0) return;
  const drawn = [...root.querySelectorAll<HTMLInputElement>('input')];
  for (const old of marked) {
    const name = nameOf(old);
    if (name === null) continue;
    const field = drawn.find((input) => nameOf(input) === name);
    // A field turned off cannot be typed in, which is what takes a mark off.
    if (field === undefined || field.disabled || field.value !== old.value) continue;
    // An empty field shows what it follows as its placeholder.
    const followsAnother = field.getAttribute('placeholder') !== old.getAttribute('placeholder');
    if (field.value === '' && followsAnother) continue;
    field.setAttribute('aria-invalid', 'true');
  }
}
