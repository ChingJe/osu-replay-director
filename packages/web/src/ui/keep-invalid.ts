/** Keeping the mark of a refused entry on its field when a panel is drawn again. */

const nameOf = (field: HTMLElement): string | null =>
  field.getAttribute('data-field') ?? field.getAttribute('data-thumb-manual');

/** What the fields under an element were last drawn of. */
const drawnOf = new WeakMap<Element, string>();

/**
 * Draws `root` again with `draw` and marks as refused (`aria-invalid`) each field that was, when
 * the field drawn in its place shows the same value. `selection` names what the fields are of:
 * after another one, which has fields of the same names, nothing is marked.
 */
export function keepingInvalid(root: HTMLElement, selection: string, draw: () => void): void {
  const marked =
    drawnOf.get(root) === selection
      ? [...root.querySelectorAll<HTMLInputElement>('input[aria-invalid="true"]')]
      : [];
  drawnOf.set(root, selection);
  draw();
  if (marked.length === 0) return;
  const drawn = [...root.querySelectorAll<HTMLInputElement>('input')];
  for (const old of marked) {
    const name = nameOf(old);
    if (name === null) continue;
    const field = drawn.find((input) => nameOf(input) === name);
    if (field?.value === old.value) field.setAttribute('aria-invalid', 'true');
  }
}
