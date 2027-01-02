/**
 * The button of a Player section and the list of players looked up before, a part of the section
 * that folds out (not a popup). One is open at a time, and it is the same element when drawn again.
 */

import type { KeptPlayer, OsuKnownPlayer } from '@ord/core';
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { websiteDay } from '../project/website-hint.ts';
import { pictureUrl } from '../render/media/pictures.ts';
import { formatCount } from '../text-format.ts';
import { icon } from './icons.ts';
import { rowKey } from './list-keys.ts';

const TIP = 'Fill in from a player looked up before';
const NOBODY = 'No player has been looked up on this computer yet.';
const NO_MATCH = 'No player by that name.';

export interface PlayerFillOptions {
  /** The section and the selection it is drawn for: a list is put back only for the same. */
  readonly key: string;
  /** What the page calls the button. */
  readonly marker: readonly [attribute: 'data-studio' | 'data-thumb', value: string];
  choose(player: OsuKnownPlayer): void;
  /** The project's kept player, listed with those of the API cache. */
  kept(): KeptPlayer | undefined;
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
  /** Called before a drawing moves the element: the focus and scroll in it are given back. */
  redrawn(): void;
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
  return el(
    'button',
    { class: 'player-fill__row', attrs: { type: 'button', 'data-player': String(player.userId) } },
    [
      face(player),
      el('span', { class: 'player-fill__who' }, [
        el('span', { class: 'player-fill__name', text: player.username }),
        where.length === 0
          ? null
          : el('span', { class: 'player-fill__where', text: where.join(' · ') }),
      ]),
      el('span', { class: 'player-fill__day', text: websiteDay(player.lookedUpAt) }),
    ],
  );
}

/** Opens the list for `options` after `head`. */
function show(options: PlayerFillOptions, button: HTMLButtonElement, head: HTMLElement): void {
  const search = el('input', {
    class: 'player-fill__find',
    attrs: { type: 'text', placeholder: 'Find a player', 'aria-label': 'Find a player' },
  });
  const rows = el('div', { class: 'player-fill__rows', attrs: { 'aria-busy': 'true' } });
  const element = el(
    'div',
    {
      class: 'player-fill is-open',
      attrs: {
        role: 'group',
        'aria-label': 'Players looked up before',
        'data-takes-esc': '',
        'data-list': 'player-fill',
      },
    },
    [el('label', { class: 'input input--sm' }, [search]), rows],
  );
  let players: readonly OsuKnownPlayer[] | null = null;
  let query = '';
  let scrolled = 0;

  const list: OpenList = {
    key: options.key,
    element,
    button,
    options,
    redrawn: () => {
      const active = document.activeElement;
      const focused = element.contains(active) ? (active as HTMLElement) : null;
      queueMicrotask(() => {
        const now = document.activeElement;
        if (!element.isConnected) return;
        rows.scrollTop = scrolled;
        if (now === null || now === document.body) focused?.focus({ preventScroll: true });
      });
    },
    close: () => {
      if (open === list) open = null;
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
  rows.addEventListener('scroll', () => {
    scrolled = rows.scrollTop;
  });

  open?.close();
  open = list;
  head.parentElement?.insertBefore(element, head.nextSibling);
  button.setAttribute('aria-expanded', 'true');
  search.focus();

  const kept = options.kept();
  call('osuApi.knownPlayers', kept === undefined ? {} : { kept }).then(
    (answer) => {
      players = answer;
      rows.setAttribute('aria-busy', 'false');
      draw();
    },
    (error: unknown) => {
      if (!element.isConnected) {
        if (open === list) list.close();
        return;
      }
      if (element.contains(document.activeElement)) leave();
      else list.close();
      options.toast(describeError(error), 'error');
    },
  );
}

/** For a screen that is hidden, not drawn again: nothing else would close its list. */
export function closePlayerFill(): void {
  open?.close();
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
      // Off the page, it was left: something drawn in between had no place for it.
      if (!open.element.isConnected) {
        open.close();
        return [];
      }
      open.button = button;
      open.options = options;
      button.setAttribute('aria-expanded', 'true');
      open.redrawn();
      return [open.element];
    },
  };
}
