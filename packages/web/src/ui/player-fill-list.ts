/**
 * The button of a Player section and the list of players looked up before that it opens. One list
 * is open at a time, and it is the same element when its section is drawn again.
 */

import type { OsuKnownPlayer } from '@ord/core';
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { websiteDay } from '../project/website-hint.ts';
import { pictureUrl } from '../render/media/pictures.ts';
import { formatCount } from '../text-format.ts';
import { closeWhenLeft } from './dismiss.ts';
import { icon } from './icons.ts';
import { rowKey } from './list-keys.ts';

const TIP = 'Fill in from a player looked up before';
const NOBODY = 'No player has been looked up on this computer yet.';
const NO_MATCH = 'No player by that name.';

export interface PlayerFillOptions {
  /** Which section this is: a list opened in it is put back only in it. */
  readonly key: string;
  /** What the page calls the button. */
  readonly marker: readonly [attribute: 'data-studio' | 'data-thumb', value: string];
  choose(player: OsuKnownPlayer): void;
  toast(message: string, kind: 'error'): void;
}

export interface PlayerFillParts {
  readonly button: HTMLButtonElement;
  /** What the section holds after its heading `head`: the list, while it is open here. */
  under(head: HTMLElement): HTMLElement[];
}

interface OpenList {
  readonly key: string;
  readonly element: HTMLElement;
  /** The button and the options of the drawing on show (each drawing makes others). */
  button: HTMLButtonElement;
  options: PlayerFillOptions;
  /** Gives the element the focus and scroll it had before it was drawn again. */
  restore(): void;
  close(): void;
}

let open: OpenList | null = null;

function face(player: Readonly<OsuKnownPlayer>): HTMLElement {
  return el('span', { class: 'player-fill__face', attrs: { 'aria-hidden': 'true' } }, [
    player.avatar === null
      ? ([...player.username][0]?.toUpperCase() ?? '')
      : el('img', {
          attrs: { src: pictureUrl(player.avatar), alt: '', loading: 'lazy', draggable: 'false' },
        }),
  ]);
}

function row(player: Readonly<OsuKnownPlayer>): HTMLButtonElement {
  const where = [
    player.countryCode,
    player.globalRank === null ? null : `#${formatCount(player.globalRank)}`,
  ].filter((part) => part !== null);
  return el('button', { class: 'player-fill__row', attrs: { type: 'button' } }, [
    face(player),
    el('span', { class: 'player-fill__who' }, [
      el('span', { class: 'player-fill__name', text: player.username }),
      where.length === 0
        ? null
        : el('span', { class: 'player-fill__where', text: where.join(' · ') }),
    ]),
    el('span', { class: 'player-fill__day', text: websiteDay(player.lookedUpAt) }),
  ]);
}

/** Opens the list for `options` after `head`. */
function show(options: PlayerFillOptions, button: HTMLButtonElement, head: HTMLElement): void {
  const lifetime = new AbortController();
  const search = el('input', {
    class: 'player-fill__find',
    attrs: { type: 'text', placeholder: 'Find a player', 'aria-label': 'Find a player' },
  });
  const rows = el('div', { class: 'player-fill__rows', attrs: { 'aria-busy': 'true' } });
  const element = el(
    'div',
    {
      class: 'player-fill is-open',
      attrs: { role: 'group', 'aria-label': 'Players looked up before' },
    },
    [el('label', { class: 'input input--sm' }, [search]), rows],
  );
  let players: readonly OsuKnownPlayer[] | null = null;
  let held: HTMLElement | null = null;
  let query = '';
  let scrolled = 0;

  const list: OpenList = {
    key: options.key,
    element,
    button,
    options,
    restore: () => {
      queueMicrotask(() => {
        const active = document.activeElement;
        if (!element.isConnected) return;
        rows.scrollTop = scrolled;
        if (active === null || active === document.body) held?.focus({ preventScroll: true });
      });
    },
    close: () => {
      if (open === list) open = null;
      lifetime.abort();
      element.remove();
      list.button.setAttribute('aria-expanded', 'false');
    },
  };
  const leave = (): void => {
    list.close();
    list.button.focus();
  };
  const shown = (): HTMLElement[] => [...rows.querySelectorAll<HTMLElement>('.player-fill__row')];
  const choose = (player: OsuKnownPlayer): void => {
    leave();
    list.options.choose(player);
  };
  const matching = (): readonly OsuKnownPlayer[] => {
    const wanted = query.toLowerCase();
    return (players ?? []).filter((player) => player.username.toLowerCase().includes(wanted));
  };
  const draw = (): void => {
    if (players === null) return;
    const found = matching().map((player) => {
      const line = row(player);
      line.addEventListener('click', () => choose(player));
      line.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowUp' && !event.altKey && shown()[0] === line) {
          event.preventDefault();
          event.stopPropagation();
          search.focus();
          return;
        }
        rowKey(event, line, { rows: shown, choose: () => choose(player) });
      });
      return line;
    });
    rows.replaceChildren(
      ...(found.length > 0
        ? found
        : [
            el('p', {
              class: 'player-fill__none',
              text: players.length === 0 ? NOBODY : NO_MATCH,
            }),
          ]),
    );
  };

  search.addEventListener('input', () => {
    query = search.value.trim();
    draw();
  });
  search.addEventListener('keydown', (event) => {
    // Esc is the list's, below; every other key typed here is the field's alone.
    if (event.key === 'Escape') return;
    event.stopPropagation();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      shown()[0]?.focus();
    } else if (event.key === 'Enter' && !event.isComposing && query !== '') {
      event.preventDefault();
      const [first] = matching();
      if (first !== undefined) choose(first);
    }
  });
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    leave();
  });
  element.addEventListener('focusin', (event) => {
    held = event.target as HTMLElement;
  });
  rows.addEventListener('scroll', () => {
    scrolled = rows.scrollTop;
  });
  // Closing at the press would move up what is under the list, and the click would miss it. The
  // click comes in the same task as the release.
  const closeAfterPress = (): void => {
    held = null;
    for (const type of ['pointerup', 'pointercancel']) {
      document.addEventListener(type, () => setTimeout(list.close, 0), {
        capture: true,
        once: true,
        signal: lifetime.signal,
      });
    }
  };
  closeWhenLeft(
    (target) => element.contains(target) || list.button.contains(target),
    // Leaving the window gives the keyboard back; a press elsewhere moves the focus by itself.
    (cause) => {
      if (cause === 'pointer') closeAfterPress();
      else if (element.contains(document.activeElement)) leave();
      else list.close();
    },
    lifetime.signal,
  );

  open?.close();
  open = list;
  head.parentElement?.insertBefore(element, head.nextSibling);
  button.setAttribute('aria-expanded', 'true');
  search.focus();
  held = search;

  call('osuApi.knownPlayers', {}).then(
    (answer) => {
      players = answer;
      rows.setAttribute('aria-busy', 'false');
      draw();
    },
    (error: unknown) => {
      if (lifetime.signal.aborted) return;
      leave();
      options.toast(describeError(error), 'error');
    },
  );
}

export function playerFill(options: PlayerFillOptions): PlayerFillParts {
  const [attribute, value] = options.marker;
  const button = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': TIP,
      'data-tip': TIP,
      'aria-expanded': 'false',
      'data-focus-key': value,
      [attribute]: value,
    },
  });
  button.append(icon('user', 'sm'));
  let heading: HTMLElement | null = null;
  button.addEventListener('click', () => {
    if (open?.key === options.key) open.close();
    else if (heading !== null) show(options, button, heading);
  });
  return {
    button,
    under: (head) => {
      heading = head;
      if (open?.key !== options.key) return [];
      open.button = button;
      open.options = options;
      button.setAttribute('aria-expanded', 'true');
      open.restore();
      return [open.element];
    },
  };
}
