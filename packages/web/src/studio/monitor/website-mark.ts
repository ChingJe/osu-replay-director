/** The mark in the monitor's header that says what the video lacks of the osu! website. */

import { el } from '../../dom.ts';
import type { WebsiteBadge } from '../../project/website-hint.ts';
import { icon } from '../../ui/icons.ts';

export interface WebsiteMarkHost {
  explain(): void;
  showProject(): void;
}

export class WebsiteMark {
  readonly element: HTMLButtonElement;
  private readonly words = el('span', { class: 'studio-webmark__words' });
  private badge: WebsiteBadge | null = null;
  private readonly neighbour: () => HTMLElement | null;

  /** `neighbour` is the control of the header that takes the focus from a mark that goes. */
  constructor(host: WebsiteMarkHost, neighbour: () => HTMLElement | null) {
    this.neighbour = neighbour;
    this.element = el(
      'button',
      {
        class: 'studio-webmark',
        attrs: { type: 'button', 'data-studio': 'website-mark' },
      },
      [icon('cloud-off', 'sm'), this.words],
    );
    this.element.hidden = true;
    this.element.addEventListener('click', () => {
      if (this.badge === null) return;
      if (this.badge.kind === 'setup') host.explain();
      else host.showProject();
    });
  }

  /** Shows `badge`; returns what it says now, for the header to measure when it changes. */
  update(badge: WebsiteBadge | null): string {
    const before = this.badge;
    this.badge = badge;
    const shown = badge === null ? '' : `${badge.kind}|${badge.text}|${badge.tip ?? ''}`;
    if (
      badge?.kind === before?.kind &&
      badge?.text === before?.text &&
      badge?.tip === before?.tip
    ) {
      return shown;
    }
    // Chromium drops the focus of a button that is hidden to the page; a closed dialog gives it back here.
    if (badge === null && document.activeElement === this.element) this.neighbour()?.focus();
    this.element.hidden = badge === null;
    if (badge === null) return shown;
    this.element.dataset.kind = badge.kind;
    this.element.classList.toggle('studio-webmark--warn', badge.kind !== 'setup');
    this.words.textContent = badge.text;
    this.element.setAttribute('aria-label', badge.text);
    if (badge.kind === 'setup') this.element.setAttribute('aria-haspopup', 'dialog');
    else this.element.removeAttribute('aria-haspopup');
    this.tip(false);
    return shown;
  }

  tip(iconAlone: boolean): void {
    const { badge } = this;
    if (badge === null) return;
    const lines = [...(iconAlone ? [badge.text] : []), ...(badge.tip === null ? [] : [badge.tip])];
    if (lines.length === 0) delete this.element.dataset.tip;
    else this.element.dataset.tip = lines.join('. ');
  }
}
