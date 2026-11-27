/** Keeping what the user is typing in a field of the inspector when the panel is drawn again. */

/**
 * Gives the field that replaced `typed` (the one of `body` with its name) what was typed in
 * `typed`, its caret and the focus, unless the value it was drawn with changed to something else
 * (an undo, another selection): what the user is typing is never lost to a redraw for another
 * change. A field only entered keeps the focus even when its value changed. Its text is committed when the user is done with it (`whenDone` in `options-form.ts`).
 *
 * A number field cannot say what is selected in it. One whose text is still the one it was
 * drawn with has not been typed in: it was entered by Tab (the browser selects all of it) or
 * clicked, so the new field selects all of its text as well, and what the user types next
 * replaces the value instead of following it. A number field typed in has its caret at the end.
 */
export function keepTyping(typed: HTMLInputElement | HTMLTextAreaElement, body: HTMLElement): void {
  const name = typed.dataset.field;
  if (name === undefined || typed.isConnected) return;
  const field = body.querySelector(`[data-field="${CSS.escape(name)}"]`);
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  if (field.type !== typed.type) return;
  // A field entered and not typed in whose value an edit changed meanwhile (the position, after
  // the pivot's change): it keeps the new value and the user's place in it.
  if (typed.value === typed.defaultValue && field.defaultValue !== typed.defaultValue) {
    field.focus();
    if (typed.selectionStart === null) field.select();
    return;
  }
  // Drawn with what was typed (it was committed meanwhile, or by an edit): it only takes the
  // focus back.
  const committed = field.defaultValue === typed.value;
  if (!committed && field.defaultValue !== typed.defaultValue) return;
  field.focus();
  field.value = typed.value;
  if (typed.selectionStart === null && typed.value === typed.defaultValue) {
    field.select();
    return;
  }
  if (typed.selectionStart !== null && typed.selectionEnd !== null) {
    field.setSelectionRange(typed.selectionStart, typed.selectionEnd);
  }
}
