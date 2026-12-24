/**
 * The one line a section of a panel has where it lacks the osu! website's values: why, and the
 * button that does something about it.
 */

import { el } from '../dom.ts';
import { sameData } from '@ord/core';
import type { WebsiteHint, WebsiteLineActions, WebsiteSection } from '../project/website-hint.ts';
import type { WebsiteNeeds } from '../project/website-needs.ts';
import { icon } from './icons.ts';

/** Draws the line of a section that draws what `needs` gives; null when it has none. */
export type WebsiteLineOf = (
  section: WebsiteSection,
  needs: () => WebsiteNeeds,
) => HTMLElement | null;

function button(
  section: WebsiteSection,
  hint: WebsiteHint,
  actions: WebsiteLineActions,
): HTMLElement | null {
  if (hint.action === null) return null;
  const setup = hint.action === 'setup';
  const made = el(
    'button',
    {
      class: 'btn btn--sm',
      attrs: {
        type: 'button',
        'data-studio': setup ? 'website-setup' : 'website-retry',
        'data-focus-key': `website-line-${section}`,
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
    [el('span', { text: hint.text }), button(section, hint, actions)],
  );
}

export function websiteLines(
  source: WebsiteLineActions & {
    hint(section: WebsiteSection, needs: WebsiteNeeds): WebsiteHint | null;
  },
): WebsiteLineOf {
  return (section, needs) => {
    const hint = source.hint(section, needs());
    return hint === null ? null : websiteLine(section, hint, source);
  };
}

interface DrawnLine {
  readonly hint: WebsiteHint | null;
  /** What it would say now. */
  readonly now: () => WebsiteHint | null;
}

/**
 * The lines of a panel that is drawn again and again: while one of its fields is typed in, no
 * line comes, goes or changes, so that the field stays where it is.
 */
export class HeldLines {
  private drawn = new Map<string, DrawnLine>();
  private before: ReadonlyMap<string, DrawnLine> = this.drawn;
  private seen = 0;
  private stale = false;

  /** A drawing starts, with the website's data as `version` counts it. */
  start(version: number): void {
    this.before = this.drawn;
    this.drawn = new Map();
    this.seen = version;
    this.stale = false;
  }

  /** The line to draw at `slot` (a section for one selection), which says what `now` gives. */
  take(slot: string, now: () => WebsiteHint | null, typing: boolean): WebsiteHint | null {
    const hint = now();
    const kept = typing ? this.before.get(slot) : undefined;
    const shown = kept === undefined ? hint : kept.hint;
    this.stale ||= !sameData(shown, hint);
    this.drawn.set(slot, { hint: shown, now });
    return shown;
  }

  /** Whether a line of the last drawing would say something else now. */
  outdated(version: number): boolean {
    if (version !== this.seen) {
      this.seen = version;
      this.stale = [...this.drawn.values()].some(({ hint, now }) => !sameData(hint, now()));
    }
    return this.stale;
  }
}
