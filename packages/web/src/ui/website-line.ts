/**
 * The one line a panel has under the name of what it shows where that lacks the osu! website's
 * values: why, and the button that does something about it.
 */

import { el } from '../dom.ts';
import { sameData } from '@ord/core';
import type { SectionNeeds, WebsiteHint, WebsiteLineActions } from '../project/website-hint.ts';
import { hintLine } from './hint-line.ts';

export type WebsitePlace = 'clips' | 'project' | 'thumbnail' | 'youtube';

/** Draws the line of a place that draws what `needs` gives; null when it has none. */
export type WebsiteLineOf = (
  place: WebsitePlace,
  needs: () => readonly SectionNeeds[],
) => HTMLElement | null;

function button(
  place: WebsitePlace,
  hint: WebsiteHint,
  actions: WebsiteLineActions,
): HTMLElement | null {
  if (hint.action === null) return null;
  const setup = hint.action === 'setup';
  const made = el('button', {
    class: 'btn btn--sm btn--ghost',
    attrs: {
      type: 'button',
      'data-studio': setup ? 'website-setup' : 'website-retry',
      'data-focus-key': `website-line-${place}`,
    },
    text: setup ? 'Set up…' : 'Retry',
  });
  // Not `disabled`, which would take the focus from a button pressed with the keyboard.
  if (!setup && actions.retrying) made.setAttribute('aria-disabled', 'true');
  made.addEventListener('click', () => {
    if (setup) actions.setUp();
    else if (!actions.retrying) actions.retry();
  });
  return made;
}

export function websiteLine(
  place: WebsitePlace,
  hint: WebsiteHint,
  actions: WebsiteLineActions,
): HTMLElement {
  const line = hintLine('website', hint.text, hint.tip, button(place, hint, actions));
  line.dataset.website = place;
  return line;
}

export function websiteLines(
  source: WebsiteLineActions & {
    hint(sections: readonly SectionNeeds[]): WebsiteHint | null;
  },
): WebsiteLineOf {
  return (place, needs) => {
    const hint = source.hint(needs());
    return hint === null ? null : websiteLine(place, hint, source);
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

  /** The line to draw at `slot` (a place for one selection), which says what `now` gives. */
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
