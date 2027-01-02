/**
 * The menu of the studio's header: the versions of the play (the open one ticked, a click opens
 * another), Save as…, Rename…, and the way to the library's Projects tab.
 */

import { el } from '../../dom.ts';
import { describeError } from '../../messages.ts';
import { closeWhenLeft } from '../../ui/dismiss.ts';
import { icon } from '../../ui/icons.ts';
import { focusItem, placeVertically, stepItem } from '../../ui/popup-place.ts';
import type { ToastKind } from '../../messages.ts';
import { shortcutLabel } from '../../keys/shortcuts.ts';
import { ago } from '../../time-ago.ts';
import { withTip } from '../panel/parts.ts';
import type { VersionFile } from './file-host.ts';

export interface VersionMenuOptions {
  readonly file: VersionFile;
  toast(message: string, kind?: ToastKind): void;
  saveAs(): void;
  rename(): void;
  /** Leaves for the library's Projects tab, on this play's versions. */
  showInProjects(): void;
  /** Asks for a replay to compare the play with; absent: it cannot be compared (Auto's). */
  readonly compare?: () => void;
}

/** The check mark of the open version (the menu's styles show it on the ticked row). */
function tick(): SVGElement {
  const mark = icon('check', 'sm');
  mark.classList.add('check');
  return mark;
}

export class VersionMenu {
  private readonly o: VersionMenuOptions;
  private shown: { readonly close: () => void } | null = null;
  /** Whether the menu is being opened (the list is asked for). */
  private opening = false;

  constructor(options: VersionMenuOptions) {
    this.o = options;
  }

  /** Opens the menu below `anchor`, or closes it when it is open. */
  toggle(anchor: HTMLElement): void {
    if (this.shown !== null) {
      this.shown.close();
      return;
    }
    if (this.opening) return;
    this.opening = true;
    this.o.file.versions().then(
      (versions) => {
        this.opening = false;
        if (anchor.isConnected) this.open(anchor, versions);
      },
      (error: unknown) => {
        this.opening = false;
        this.o.toast(describeError(error), 'error');
      },
    );
  }

  private open(anchor: HTMLElement, versions: Awaited<ReturnType<VersionFile['versions']>>): void {
    const { file, compare } = this.o;
    const current = file.id();
    const now = Date.now();
    const lifetime = new AbortController();
    const entries: HTMLButtonElement[] = [];
    const item = (
      name: string,
      children: (Node | string)[],
      run: () => void,
    ): HTMLButtonElement => {
      const button = el(
        'button',
        { class: 'menu__item', attrs: { type: 'button', role: 'menuitem', 'data-item': name } },
        children,
      );
      button.addEventListener('click', () => {
        close();
        run();
      });
      entries.push(button);
      return button;
    };
    const play = file.play();
    const rows = versions.map((version) => {
      const row = item(
        'version',
        [
          tick(),
          el('span', { class: 'menu__label', text: version.meta?.name ?? '' }),
          el('span', {
            class: 'shortcut',
            text: `saved ${ago(version.modifiedAt, now)}`,
          }),
        ],
        () => this.switchTo(version.id),
      );
      row.dataset.version = version.id;
      const open = version.id === current;
      row.setAttribute('aria-selected', String(open));
      row.classList.toggle('is-current', open);
      if (open) row.setAttribute('aria-current', 'true');
      return row;
    });
    const draft =
      current === null || !versions.some((version) => version.id === current)
        ? [
            el(
              'div',
              {
                class: 'menu__item version-menu__draft',
                attrs: { 'aria-selected': 'true', 'data-version': 'draft' },
              },
              [
                tick(),
                el('span', { class: 'menu__label', text: file.name() }),
                el('span', { class: 'shortcut', text: 'Unsaved draft' }),
              ],
            ),
          ]
        : [];
    const menu = el(
      'div',
      { class: 'menu is-open version-menu', attrs: { role: 'menu', tabindex: '-1' } },
      [
        el('div', { class: 'version-menu__play' }, [
          el('span', { class: 'menu__header', text: 'This replay' }),
          el('b', { text: play.title }),
          el('span', { class: 'faint', text: play.subtitle }),
        ]),
        el('div', {
          class: 'menu__header',
          text: `Versions · ${versions.length}`,
        }),
        ...draft,
        ...rows,
        el('div', { class: 'menu__sep' }),
        item(
          'save-as',
          [el('span', { class: 'menu__label', text: 'Save as…' }), this.key('studio.saveAs')],
          () => this.o.saveAs(),
        ),
        item(
          'rename',
          [el('span', { class: 'menu__label', text: 'Rename…' }), this.key('studio.renameProject')],
          () => this.o.rename(),
        ),
        ...(compare === undefined
          ? []
          : [
              item(
                'compare',
                [el('span', { class: 'menu__label', text: 'Compare with…' })],
                compare,
              ),
            ]),
        el('div', { class: 'menu__sep' }),
        withTip(
          item(
            'show-projects',
            [el('span', { class: 'menu__label', text: 'Show all versions in Library › Projects' })],
            () => this.o.showInProjects(),
          ),
          'Opening this replay again opens the 16:9 version edited last, or the 9:16 one when there is no 16:9 version.',
        ),
      ],
    );
    const close = (): void => {
      if (this.shown === null) return;
      this.shown = null;
      lifetime.abort();
      menu.remove();
      anchor.setAttribute('aria-expanded', 'false');
    };
    this.shown = { close };
    document.body.append(menu);
    const rect = anchor.getBoundingClientRect();
    placeVertically(menu, rect);
    menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8))}px`;
    anchor.setAttribute('aria-expanded', 'true');
    closeWhenLeft(
      (target) => menu.contains(target) || anchor.contains(target),
      () => close(),
      lifetime.signal,
    );
    menu.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          close();
          anchor.focus();
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          stepItem(menu, entries, event.key === 'ArrowDown' ? 1 : -1);
        }
      },
      { signal: lifetime.signal },
    );
    focusItem(
      menu,
      entries[
        Math.max(
          0,
          versions.findIndex((version) => version.id === current),
        )
      ],
    );
  }

  private key(id: string): HTMLElement {
    return el('span', { class: 'shortcut', text: shortcutLabel(id) });
  }

  private switchTo(id: string): void {
    this.o.file.switchTo(id).then(
      (opened) => {
        if (opened) this.o.toast(`Opened ‘${this.o.file.name()}’`);
      },
      (error: unknown) => this.o.toast(describeError(error), 'error'),
    );
  }

  /** Closes the menu if it is open (the studio is going away). */
  dispose(): void {
    this.shown?.close();
  }
}
