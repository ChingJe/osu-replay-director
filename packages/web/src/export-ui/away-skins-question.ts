import { exportQuestion } from '../project/skin-messages.ts';
import type { MadeWithSkins, NamedSkin } from '../project/skin-messages.ts';
import type { ClipUses } from '../project/skin-replacement.ts';
import { el } from '../dom.ts';
import { openDialog } from '../ui/dialog.ts';

/** Asks whether to export `made` although the skins `away`, which `uses` of it have, cannot be read; closing it says no. */
export function askToExportWithout(
  away: readonly NamedSkin[],
  uses: ClipUses,
  defaultName: string,
  made: MadeWithSkins,
): Promise<boolean> {
  return new Promise((resolve) => {
    let anyway = false;
    const dialog = openDialog({
      title: away.length === 1 ? 'A skin cannot be read now' : 'Skins cannot be read now',
      name: 'away-skins',
      size: 'sm',
      onClose: () => resolve(anyway),
    });
    dialog.body.append(
      el('p', { class: 'export-note', text: exportQuestion(away, uses, defaultName, made) }),
    );
    const cancel = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-away-skins-action': 'cancel' },
    });
    const confirm = el('button', {
      class: 'btn btn--primary',
      text: 'Export anyway',
      attrs: { type: 'button', 'data-away-skins-action': 'export' },
    });
    cancel.addEventListener('click', () => dialog.close());
    confirm.addEventListener('click', () => {
      anyway = true;
      dialog.close();
    });
    dialog.footer.append(el('span', { class: 'toolbar__spacer' }), cancel, confirm);
  });
}
