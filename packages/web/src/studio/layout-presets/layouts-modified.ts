/**
 * The boxes at the top of the studio's Layouts tab: "Modified from <layout preset>", which lists
 * what the look changed and offers to save or revert it, and the note for a layout preset the
 * project was made with that is no longer there.
 */

import type { LayoutPresetChange } from '@ord/core';
import { el } from '../../dom.ts';

/** Most changes the Modified box lists; the rest are counted. */
const MAX_LISTED_CHANGES = 6;

/**
 * What the buttons of the boxes do. For a built-in layout preset, which cannot be written over,
 * `saveTo` is "save as new" and `revert` applies the built-in one again.
 */
export interface ModifiedActions {
  /** Saves the look over the layout preset the project was made with. */
  saveTo(): void;
  saveAsNew(): void;
  /** Applies the layout preset again, going back to what it holds. */
  revert(): void;
}

function action(label: string, name: string, run: () => void, primary = false): HTMLElement {
  const button = el('button', {
    class: primary ? 'btn btn--primary btn--sm' : 'btn btn--ghost btn--sm',
    text: label,
    attrs: { type: 'button', 'data-studio': name },
  });
  button.addEventListener('click', run);
  return button;
}

/** The layout preset the project was made with is not available: the look stays, saving makes a new layout preset. */
export function unavailableBox(actions: Pick<ModifiedActions, 'saveAsNew'>): HTMLElement {
  return el(
    'div',
    { class: 'studio-modified', attrs: { 'data-studio': 'layout-preset-unavailable' } },
    [
      el('div', { class: 'studio-modified__head' }, [
        el('b', { text: 'Layout preset not available' }),
        ' · this project was made with a layout preset that is deleted or cannot be read',
      ]),
      el('ul', { class: 'studio-modified__list' }, [
        el('li', { class: 'faint', text: 'The project keeps its look as it is.' }),
      ]),
      el('div', { class: 'studio-modified__actions' }, [
        action('Save to layout preset', 'save-to-layout-preset', actions.saveAsNew, true),
      ]),
    ],
  );
}

/** "Modified from <layout preset>": what changed, and saving or reverting it. */
export function modifiedBox(
  applied: { name: string; changes: LayoutPresetChange[] },
  actions: ModifiedActions,
): HTMLElement {
  const { name, changes } = applied;
  const listed = changes
    .slice(0, MAX_LISTED_CHANGES)
    .map((change) =>
      el('li', {}, [`${change.label}: `, el('s', { text: change.from }), ` → ${change.to}`]),
    );
  const more = changes.length - listed.length;
  return el('div', { class: 'studio-modified', attrs: { 'data-studio': 'modified' } }, [
    el('div', { class: 'studio-modified__head' }, [
      el('b', { text: 'Modified' }),
      ` from “${name}” · ${changes.length} change${changes.length === 1 ? '' : 's'}`,
    ]),
    el('ul', { class: 'studio-modified__list' }, [
      ...listed,
      ...(more > 0 ? [el('li', { class: 'faint', text: `and ${more} more` })] : []),
    ]),
    el('div', { class: 'studio-modified__actions' }, [
      action('Save to layout preset', 'save-to-layout-preset', actions.saveTo, true),
      action('Save as new…', 'save-as-new', actions.saveAsNew),
      action('Revert', 'revert-layout-preset', actions.revert),
    ]),
  ]);
}
