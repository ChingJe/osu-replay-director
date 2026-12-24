/**
 * What the osu! API adds, told over the studio: a player card drawn without the website and one
 * drawn with it, and the way to set the API up.
 */

import { el } from '../../dom.ts';
import { openDialog } from '../../ui/dialog.ts';
import { icon } from '../../ui/icons.ts';
import { sampleCard } from '../../ui/api-sample-card.ts';

function figure(caption: string, connected: boolean): HTMLElement {
  return el('figure', { attrs: { 'data-card': connected ? 'connected' : 'not-connected' } }, [
    el('div', { class: 'website-adds__picture', attrs: { 'aria-hidden': 'true' } }, [
      sampleCard(connected),
    ]),
    el('figcaption', { text: caption }),
  ]);
}

export function openWebsiteDialog(actions: { setUp(): void; hide(): void }): void {
  const dialog = openDialog({
    title: 'What the osu! API adds',
    name: 'website-data',
    size: 'lg',
  });
  dialog.body.append(
    el('div', { class: 'website-adds' }, [
      figure('Not connected', false),
      figure('Connected', true),
    ]),
    el('p', {
      text: 'Leaderboards, avatars, ranks, best scores and beatmap data. Free, with your own osu! account.',
    }),
  );
  const button = (name: string, variant: string, label: string, run: () => void): HTMLElement => {
    const made = el('button', {
      class: `btn ${variant}`,
      text: label,
      attrs: { type: 'button', 'data-website-action': name },
    });
    made.addEventListener('click', () => {
      dialog.close();
      run();
    });
    return made;
  };
  const setUp = button('setup', 'btn--primary', 'Set up osu! API…', () => actions.setUp());
  setUp.prepend(icon('key-round', 'sm'));
  dialog.footer.classList.add('website-adds__actions');
  dialog.footer.append(
    setUp,
    button('close', '', 'Close', () => {}),
    button('hide', 'btn--ghost', 'Don’t show again', () => actions.hide()),
  );
}
