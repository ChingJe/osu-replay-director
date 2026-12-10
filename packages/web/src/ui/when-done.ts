/** Committing the text of a field when the user is done with it. */

/**
 * Calls `commit` when the user is done with `field` (it lost the focus, the browser told of a
 * change, or the caller calls the function returned, on Enter) and its text is not the one last
 * committed or drawn. The browser's change event alone would miss text the inspector gave back to a field drawn again while it was typed in (it does
 * not report a value set by the page), and would leave it uncommitted.
 */
export function whenDone(
  field: HTMLInputElement | HTMLTextAreaElement,
  commit: () => void,
): () => void {
  let last = field.value;
  const done = (): void => {
    // A field drawn over (its text given to the field that replaced it) commits nothing. The
    // browser tells it of the lost focus before it is out of the page, so it is marked
    // (`keepTyping`) as well.
    if (!field.isConnected || 'replaced' in field.dataset || field.value === last) return;
    last = field.value;
    commit();
  };
  field.addEventListener('change', done);
  field.addEventListener('blur', done);
  return done;
}
