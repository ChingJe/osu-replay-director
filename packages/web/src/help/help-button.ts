/**
 * "?" help buttons: a small icon next to a control or heading that opens a
 * popover with a few sentences on what it is and what it affects. Pointing at
 * the button, or tabbing to it, opens the popover after a short delay and
 * leaving closes it; a click pins it open until Esc, a press elsewhere or
 * another click on the button (the rules are in `popover-controller.ts`).
 * Only one is open at a time.
 *
 * A button named after a help topic shows that topic's title and first
 * paragraphs, and "View in the manual →" opens the manual at it.
 */

import { el } from '../dom.ts';
import { openManual } from './manual.ts';
import { HelpPopoverController } from './popover-controller.ts';
import type { PointerKind } from './popover-controller.ts';
import { manualUrl } from './manual-links.ts';
import { helpTopic, popoverContent } from './topics.ts';
import type { PopoverContent } from './topics.ts';
import { icon } from '../ui/icons.ts';

/** A "?" button with what its popover says. */
interface Anchor {
  readonly button: HTMLButtonElement;
  readonly content: PopoverContent;
}

/** How many popovers have been shown, for their unique ids. */
let popoverCount = 0;

/** The popover that is showing, with what takes it away. */
let shown: {
  readonly anchor: Anchor;
  readonly popover: HTMLElement;
  readonly end: () => void;
} | null = null;

const controller = new HelpPopoverController<Anchor>({
  setTimer: (callback, ms) => window.setTimeout(callback, ms),
  clearTimer: (timer) => window.clearTimeout(timer),
  show: (anchor) => show(anchor),
  hide: (anchor) => {
    if (shown?.anchor === anchor) {
      shown.end();
      shown = null;
    }
  },
});

/**
 * A "?" button for the help topic `name` (also `data-help`, for tests). When
 * there is no topic of that name, the popover shows `title` and `text` (one
 * paragraph, or several), and links to the manual section `manualTopic` when
 * that is given.
 */
export function helpButton(
  name: string,
  title?: string,
  text?: string | readonly string[],
  manualTopic?: string,
): HTMLButtonElement {
  const content = popoverContent(name, title, text, manualTopic);
  trackTabbing();
  const button = el('button', {
    class: 'help',
    attrs: {
      type: 'button',
      'aria-label': `About: ${content.title}`,
      'aria-expanded': 'false',
      'data-help': name,
      'data-focus-key': `help:${name}`,
    },
  });
  button.append(icon('circle-help'));
  const anchor: Anchor = { button, content };
  button.addEventListener('pointerenter', (event) =>
    controller.pointerEnter(anchor, pointerKind(event)),
  );
  button.addEventListener('pointerleave', () => controller.pointerLeave(anchor));
  // A scroll that starts on the button cancels the pointer, so it never counts as a hover.
  button.addEventListener('pointercancel', () => controller.pointerLeave(anchor));
  button.addEventListener('focus', () => controller.focus(anchor, tabbedIn));
  button.addEventListener('blur', () => controller.blur(anchor));
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    controller.click(anchor);
  });
  return button;
}

/**
 * Whether the focus that is arriving came from the Tab key. Only that opens a popover: a focus
 * the script gives back (when the manual or a popover closes) or a click gives does not.
 */
let tabbedIn = false;
let tracking = false;

function trackTabbing(): void {
  if (tracking) return;
  tracking = true;
  document.addEventListener('keydown', (event) => (tabbedIn = event.key === 'Tab'), true);
  document.addEventListener('pointerdown', () => (tabbedIn = false), true);
}

function pointerKind(event: PointerEvent): PointerKind {
  return event.pointerType === 'touch' || event.pointerType === 'pen' ? event.pointerType : 'mouse';
}

function show(anchor: Anchor): void {
  const { button, content } = anchor;
  const { title, list, paragraphs, topicId } = content;
  const popover = el('div', { class: 'popover is-open', attrs: { role: 'dialog' } }, [
    el('h4', { text: title }),
    ...(list.length === 0
      ? []
      : [
          el(
            'ul',
            {},
            list.map((text) => el('li', { text })),
          ),
        ]),
    ...paragraphs.map((text) => el('p', { text })),
  ]);
  popover.setAttribute('aria-label', title);
  popover.id = `help-popover-${++popoverCount}`;
  // A popover of a button inside a modal dialog has to be inside it: the dialog is in the top
  // layer, over the rest of the page, which is out of reach while it is open.
  const modal = button.closest('dialog');
  if (topicId !== null) {
    const topic = helpTopic(topicId);
    const attrs = { 'data-help-manual': topicId };
    let more: HTMLElement;
    if (modal === null || topic === undefined) {
      more = el('button', {
        class: 'link-btn',
        text: 'View in the manual →',
        attrs: { type: 'button', ...attrs },
      });
      more.addEventListener('click', () => {
        controller.outsidePress();
        // The manual gives the focus back to the "?" when it closes.
        button.focus();
        openManual(topicId);
      });
    } else {
      // The in-app manual would open behind the dialog, so the dialog's popovers go to the
      // online manual, which the desktop shell opens in the browser.
      more = el('a', {
        class: 'link-btn',
        text: 'View in the manual →',
        attrs: {
          href: manualUrl(topicId, topic.screen),
          target: '_blank',
          rel: 'noreferrer',
          ...attrs,
        },
      });
    }
    popover.append(el('div', { class: 'popover__more' }, [more]));
  }
  (modal ?? document.body).append(popover);
  const place = (): void => {
    const rect = button.getBoundingClientRect();
    const width = popover.offsetWidth;
    const height = popover.offsetHeight;
    const left = Math.min(
      window.innerWidth - width - 8,
      Math.max(8, rect.left + rect.width / 2 - width / 2),
    );
    const below = rect.bottom + 8;
    popover.style.left = `${left}px`;
    popover.style.top = `${below + height <= window.innerHeight - 8 ? below : rect.top - height - 8}px`;
  };
  place();
  const lifetime = new AbortController();
  const listen = { signal: lifetime.signal };
  popover.addEventListener('pointerenter', () => controller.popoverEnter(), listen);
  popover.addEventListener('pointerleave', () => controller.popoverLeave(), listen);
  popover.addEventListener('pointerdown', () => controller.popoverPress(), listen);
  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target as Node;
      if (!popover.contains(target) && !button.contains(target)) controller.outsidePress();
    },
    { ...listen, capture: true },
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !button.isConnected) return;
      event.preventDefault();
      event.stopPropagation();
      // The focus goes back to the "?" only when it was there or in the popover: a popover that
      // hovering opened can rest open while the user types somewhere else.
      const active = document.activeElement;
      const focusHere = active === button || (active !== null && popover.contains(active));
      controller.escape();
      if (focusHere) button.focus();
    },
    { ...listen, capture: true },
  );
  // A "?" that goes away (its panel is drawn again) or whose dialog closes takes its popover
  // with it: nothing would tell the controller otherwise, and a pinned one would block the next.
  const gone = (): boolean => !button.isConnected || (modal !== null && !modal.open);
  const watcher = new MutationObserver(() => {
    if (gone()) controller.outsidePress();
  });
  watcher.observe(document, { childList: true, subtree: true });
  modal?.addEventListener('close', () => controller.outsidePress(), listen);
  window.addEventListener('scroll', place, { ...listen, capture: true });
  window.addEventListener('resize', place, listen);
  button.setAttribute('aria-expanded', 'true');
  button.setAttribute('aria-controls', popover.id);
  shown = {
    anchor,
    popover,
    end: () => {
      lifetime.abort();
      watcher.disconnect();
      popover.remove();
      button.setAttribute('aria-expanded', 'false');
      button.removeAttribute('aria-controls');
    },
  };
}
