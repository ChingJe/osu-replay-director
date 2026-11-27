/**
 * The mark that stays on the page for as long as something is not saved (see
 * `save-problems.ts`): the short reason on the mark, the details in its tooltip, and a click
 * tries again. It is gone once everything is written.
 */

import { el } from '../../dom.ts';
import { retrySaves } from '../../project/save-guard.ts';
import { onSaveProblem, shownProblem } from '../../save-problems.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';

/** Mounts the mark in the page; it shows itself and hides again by itself. */
export function mountSaveIndicator(): void {
  const text = el('span', { class: 'save-indicator__text' });
  const button = el(
    'button',
    { class: 'save-indicator', attrs: { type: 'button', hidden: '', 'data-save-indicator': '' } },
    [icon('triangle-alert'), text, el('b', { class: 'save-indicator__retry', text: 'Retry' })],
  );
  button.addEventListener('click', () => {
    button.disabled = true;
    void retrySaves().then((saved) => {
      button.disabled = false;
      if (saved) showToast('Saved.', 'success');
    });
  });
  const render = (): void => {
    const problem = shownProblem();
    button.hidden = problem === null;
    if (problem === null) return;
    text.textContent = problem.short;
    button.setAttribute('data-tip', `${problem.detail} Click to try again.`);
    button.setAttribute('aria-label', `${problem.short} Retry`);
  };
  onSaveProblem(render);
  document.body.append(button);
  render();
}
