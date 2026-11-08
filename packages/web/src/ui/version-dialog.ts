/**
 * The dialog that asks for the name of a version (Save as…, Rename…): a field with the name
 * checked as it is typed, and the answer of what is done with it (a refusal shows under the
 * field and the dialog stays).
 */

import { freeProjectName, nextProjectName, versionNameProblem } from '@ord/core';
import { el } from '../dom.ts';
import { describeError } from '../messages.ts';
import { openDialog } from './dialog.ts';

/** A line of the dialog's text: plain, or a name in bold. */
type IntroPart = string | { readonly bold: string };

interface VersionNameDialog {
  readonly title: string;
  /** For tests (`data-dialog`). */
  readonly name: string;
  readonly intro: readonly IntroPart[];
  /** The name the field starts with. */
  readonly value: string;
  /** The confirm button's words. */
  readonly action: string;
  /** What is wrong with a name as typed; null when it is fine. */
  problem(name: string): string | null;
  /** Does what the name is for; rejects with the reason the user is told. */
  submit(name: string): Promise<void>;
}

/**
 * Asks for a name. Resolves to the name (without the spaces around it) once `submit` has
 * accepted it, or to null when the dialog was closed first.
 */
function askVersionName(options: VersionNameDialog): Promise<string | null> {
  return new Promise((resolve) => {
    let result: string | null = null;
    const dialog = openDialog({
      title: options.title,
      name: 'version-name',
      size: 'sm',
      onClose: () => resolve(result),
    });
    dialog.dialog.dataset.kind = options.name;
    const input = el('input', {
      attrs: {
        type: 'text',
        value: options.value,
        'aria-label': 'Version name',
        'data-field': 'version-name',
        spellcheck: 'false',
      },
    });
    const problem = el('p', {
      class: 'version-dialog__problem',
      attrs: { 'data-field': 'name-problem', role: 'alert' },
    });
    const cancel = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    const confirm = el('button', {
      class: 'btn btn--primary',
      text: options.action,
      attrs: { type: 'button', 'data-action': 'confirm' },
    });
    let busy = false;
    /** A refusal of `submit`, shown until the name is edited. */
    let refused: string | null = null;
    const refresh = (): void => {
      const found = refused ?? options.problem(input.value);
      problem.textContent = found ?? '';
      input.setAttribute('aria-invalid', String(found !== null));
      confirm.disabled = busy || options.problem(input.value) !== null;
    };
    input.addEventListener('input', () => {
      refused = null;
      refresh();
    });
    const submit = (): void => {
      if (busy || options.problem(input.value) !== null) return;
      const name = input.value.trim();
      busy = true;
      refresh();
      options.submit(name).then(
        () => {
          result = name;
          dialog.close();
        },
        (error: unknown) => {
          busy = false;
          refused = describeError(error);
          refresh();
        },
      );
    };
    confirm.addEventListener('click', submit);
    cancel.addEventListener('click', () => dialog.close());
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      submit();
    });
    dialog.body.append(
      el(
        'p',
        { class: 'version-dialog__intro' },
        options.intro.map((part) =>
          typeof part === 'string' ? part : el('b', { text: part.bold }),
        ),
      ),
      el('label', { class: 'input' }, [input]),
      problem,
    );
    dialog.footer.append(cancel, confirm);
    refresh();
    input.focus();
    input.select();
  });
}

/**
 * Asks for the name of a version made as a copy of `current`: the name starts as the current one
 * with the next number ("Final cut 2"); for a draft (`draft`), as the play's title, which is how
 * its first write would be named. `taken` are the names the play's versions have.
 */
export function askCopyVersion(options: {
  /** The dialog's title and its name for tests: Save as…, or Save a copy as…. */
  readonly title: string;
  readonly name: string;
  readonly current: string;
  readonly draft: boolean;
  readonly taken: readonly string[];
  /** Whether the studio goes on in the copy (Save as…) or not (a copy from the list). */
  readonly goesOn: boolean;
  submit(name: string): Promise<void>;
}): Promise<string | null> {
  return askVersionName({
    title: options.title,
    name: options.name,
    intro: [
      'Copies the timeline, layout and media of ',
      { bold: options.current },
      ` into a new version of this replay. ${options.goesOn ? 'You keep working in the copy; the original' : 'The original'} stays as it is.`,
    ],
    value: options.draft
      ? freeProjectName(options.current, options.taken)
      : nextProjectName(options.current, options.taken),
    action: 'Save',
    problem: (name) => versionNameProblem(name, options.taken),
    submit: options.submit,
  });
}

/** Asks for the new name of the version `current`; `taken` are the names of the play's other versions. */
export function askRenameVersion(options: {
  readonly current: string;
  readonly taken: readonly string[];
  submit(name: string): Promise<void>;
}): Promise<string | null> {
  return askVersionName({
    title: 'Rename…',
    name: 'rename',
    intro: [
      'Changes the name of ',
      { bold: options.current },
      '. Its timeline and layout stay as they are.',
    ],
    value: options.current,
    action: 'Rename',
    problem: (name) => versionNameProblem(name, options.taken),
    submit: options.submit,
  });
}
