/**
 * The question asked when something would go on while changes are not saved: the player is left,
 * or the window closed. The changes stay in memory (and the Not saved mark stays) when the user
 * goes on, but they are lost when the app ends.
 */

import { el } from '../../dom.ts';
import { settleSaves } from '../../project/save-guard.ts';
import { STILL_SAVING, saveProblem } from '../../save-problems.ts';
import { openDialog } from '../../ui/dialog.ts';

/**
 * Asks; resolves to true when the user chose to go on (`goOn`) or the changes were saved meanwhile,
 * false for `stay` or a dismissal.
 */
export function askUnsaved(options: {
  title: string;
  /** What going on would mean. */
  consequence: string;
  stay: string;
  goOn: string;
}): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    const answer = (goOn: boolean): void => {
      if (answered) return;
      answered = true;
      resolve(goOn);
    };
    const { body, footer, close } = openDialog({
      title: options.title,
      name: 'unsaved',
      size: 'sm',
      onClose: () => answer(false),
    });
    const isStillSaving = (): boolean => {
      const problem = saveProblem();
      body.replaceChildren(
        el('p', { text: problem?.short ?? STILL_SAVING }),
        ...(problem === null ? [] : [el('p', { class: 'faint', text: problem.detail })]),
        el('p', { text: options.consequence }),
      );
      return problem === null;
    };
    void (async () => {
      while (!answered && isStillSaving()) {
        if (!(await settleSaves())) continue;
        answer(true);
        close();
      }
    })();
    const stay = el('button', {
      class: 'btn btn--primary',
      text: options.stay,
      attrs: { type: 'button', 'data-action': 'stay' },
    });
    const goOn = el('button', {
      class: 'btn btn--danger',
      text: options.goOn,
      attrs: { type: 'button', 'data-action': 'go-on' },
    });
    stay.addEventListener('click', close);
    goOn.addEventListener('click', () => {
      answer(true);
      close();
    });
    footer.append(goOn, stay);
    stay.focus();
  });
}
