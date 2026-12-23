/**
 * The one line a section of a panel has where it lacks the osu! website's values: why, and the
 * button that does something about it.
 */

import { el } from '../dom.ts';
import { sameData } from '@ord/core';
import type { WebsiteHint, WebsiteLineActions, WebsiteSection } from '../project/website-hint.ts';
import type { WebsiteNeeds } from '../project/website-needs.ts';
import { icon } from './icons.ts';

/** Draws the line of a section that draws `needs`; null when it has none. */
export type WebsiteLineOf = (section: WebsiteSection, needs: WebsiteNeeds) => HTMLElement | null;

function button(hint: WebsiteHint, actions: WebsiteLineActions): HTMLElement | null {
  if (hint.action === null) return null;
  const setup = hint.action === 'setup';
  const made = el(
    'button',
    {
      class: 'btn btn--sm',
      attrs: {
        type: 'button',
        'data-studio': setup ? 'website-setup' : 'website-retry',
        'data-focus-key': 'website-line',
      },
    },
    setup ? [icon('key-round', 'sm'), 'Set up osu! API…'] : ['Retry'],
  );
  // Not `disabled`, which would take the focus from a button pressed with the keyboard.
  if (!setup && actions.retrying) made.setAttribute('aria-disabled', 'true');
  made.addEventListener('click', () => {
    if (setup) actions.setUp();
    else if (!actions.retrying) actions.retry();
  });
  return made;
}

export function websiteLine(
  section: WebsiteSection,
  hint: WebsiteHint,
  actions: WebsiteLineActions,
): HTMLElement {
  return el(
    'div',
    {
      class: hint.warning ? 'website-line website-line--warn' : 'website-line',
      attrs: { 'data-website': section },
    },
    [el('span', { text: hint.text }), button(hint, actions)],
  );
}

/** The lines as `source` words them, for a panel that holds its drawing back while typed in. */
export function websiteLines(
  source: WebsiteLineActions & {
    hint(section: WebsiteSection, needs: WebsiteNeeds): WebsiteHint | null;
  },
): WebsiteLineOf {
  return (section, needs) => {
    const hint = source.hint(section, needs);
    return hint === null ? null : websiteLine(section, hint, source);
  };
}

/**
 * The lines of a panel that is drawn again and again: while one of its fields is typed in, no
 * line comes, goes or changes, so that the field stays where it is.
 */
export class HeldLines {
  private readonly drawn = new Map<string, WebsiteHint | null>();
  /** Whether a line of the last drawing is not what it would be once the field is left. */
  holding = false;

  /** The line to draw at `slot` (a section for one selection) that would now say `hint`. */
  take(slot: string, hint: WebsiteHint | null, typing: boolean): WebsiteHint | null {
    const kept = this.drawn.get(slot);
    if (typing && kept !== undefined) {
      this.holding ||= !sameData(kept, hint);
      return kept;
    }
    this.drawn.set(slot, hint);
    return hint;
  }
}
