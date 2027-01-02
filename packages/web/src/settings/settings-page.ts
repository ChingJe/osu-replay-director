/**
 * The page of the settings: the category list with the search box, and the content that shows
 * the rows of the category, or the rows that match the search in every category.
 */

import { el } from '../dom.ts';
import { helpButton } from '../help/help-button.ts';
import { highlightPieces, queryWords } from '../help/search.ts';
import { icon } from '../ui/icons.ts';
import { keepingFocus } from '../ui/keep-focus.ts';
import { holdWhilePressed } from '../ui/press-hold.ts';
import type { PressHold } from '../ui/press-hold.ts';
import { openSelectIn } from '../ui/select.ts';
import {
  BUILDERS,
  CATEGORY_ICONS,
  CATEGORY_INTROS,
  searchExtra,
  visibleRows,
} from './settings-builders.ts';
import { CATEGORY_INFO, SETTING_ROWS, SETTINGS_CATEGORIES, rowMatches } from './setting-rows.ts';
import type { SettingRow, SettingsCategory } from './setting-rows.ts';
import type { SettingsContext } from './settings-context.ts';

/**
 * How the focus is kept as rows are drawn again: a field being typed in keeps it in the field drawn
 * in its place, and a control that a row no longer draws (a row whose buttons change with what it
 * shows) gives it to the first control of the row, not to the page.
 */
const KEEP_FOCUS = { fields: true, fallback: 'row' } as const;

const idsOf = (rows: readonly SettingRow[]): string => rows.map((row) => row.id).join(' ');

export class SettingsPage {
  readonly search = el('input', {
    attrs: {
      id: 'settings-search',
      type: 'search',
      placeholder: 'Search settings',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Search settings',
    },
  });
  /** What the category shows under its lead. */
  readonly #intro = el('div', { class: 'settings__intro' });
  readonly nav = el('div', { class: 'settings__cats', attrs: { role: 'list' } });
  readonly page = el('div', { class: 'settings__page' });
  readonly content = el('main', { class: 'settings__content', attrs: { id: 'settings-content' } }, [
    this.page,
  ]);
  category: SettingsCategory;
  query = '';
  readonly #ctx: SettingsContext;
  readonly #load: (category: SettingsCategory, again?: boolean) => void;
  /** The category shown last, to open at the next time. */
  readonly #remember: (category: SettingsCategory) => void;
  /** Holds the drawing of rows back while a control of the page is pressed. */
  readonly #press: PressHold;
  /** The ids of the rows the page shows, in order. */
  #shown = '';
  /** What the list of the categories was drawn from. */
  #navDrawn = '';
  /** The rows to draw again once the press ends. */
  readonly #heldRows = new Set<string>();

  constructor(
    ctx: SettingsContext,
    first: SettingsCategory,
    load: (category: SettingsCategory, again?: boolean) => void,
    remember: (category: SettingsCategory) => void,
  ) {
    this.#ctx = ctx;
    this.category = first;
    this.#load = load;
    this.#remember = remember;
    this.#press = holdWhilePressed(this.page, () => {
      const rows = [...this.#heldRows];
      this.#heldRows.clear();
      for (const id of rows) this.refreshRow(id);
    });
    this.search.addEventListener('input', () => {
      this.query = this.search.value;
      this.content.scrollTop = 0;
      this.renderContent();
    });
  }

  #marked(text: string, words: readonly string[]): (Node | string)[] {
    return highlightPieces(text, words).map((piece) =>
      piece.hit ? el('mark', { text: piece.text }) : piece.text,
    );
  }

  #rowElement(row: SettingRow, words: readonly string[]): HTMLElement {
    const builder = BUILDERS[row.id]!;
    const label = el('div', { class: 'setting__label' }, [
      el('span', {}, this.#marked(row.label, words)),
      helpButton(row.help),
    ]);
    const text = el('div', { class: 'setting__text' }, [label]);
    // What a row does is the hover tip of its name; only a consequence to weigh stays on screen.
    // A row that is off says why instead.
    const off = builder.off?.(this.#ctx) ?? null;
    if (off !== null) label.dataset.tip = off;
    else if (row.description) label.dataset.tip = row.description;
    if (row.inline)
      text.append(el('p', { class: 'setting__desc' }, this.#marked(row.inline, words)));
    const described = builder.describe?.(this.#ctx);
    if (described) text.append(el('p', { class: 'setting__desc' }, described));
    return el(
      'div',
      {
        class: `setting${row.wide ? ' setting--wide' : ''}${off === null ? '' : ' setting--off'}`,
        attrs: { id: `setting-${row.id}`, 'data-setting': row.id, 'data-focus-key': row.id },
      },
      [text, el('div', { class: 'setting__control' }, [builder.build(this.#ctx)])],
    );
  }

  #renderNav(words: readonly string[], counts: ReadonlyMap<SettingsCategory, number>): void {
    // The same list is left as it is: a category just chosen has the focus.
    const drawn = JSON.stringify([words.length > 0, this.category, ...counts]);
    if (drawn === this.#navDrawn) return;
    this.#navDrawn = drawn;
    this.nav.replaceChildren(
      ...SETTINGS_CATEGORIES.map((id) => {
        const count = counts.get(id) ?? 0;
        const button = el(
          'button',
          {
            class: 'settings__cat',
            attrs: {
              type: 'button',
              role: 'listitem',
              'data-category': id,
              'aria-current': String(words.length === 0 && id === this.category),
            },
          },
          [icon(CATEGORY_ICONS[id]), el('span', { text: CATEGORY_INFO[id].title })],
        );
        if (words.length > 0) {
          button.classList.toggle('is-empty', count === 0);
          if (count > 0)
            button.append(el('span', { class: 'settings__count num', text: String(count) }));
        }
        button.addEventListener('click', () => this.show(id));
        return button;
      }),
    );
  }

  /** Whether the page lists `row`: the category's rows, or those the search for `words` finds. */
  #lists(row: SettingRow, words: readonly string[]): boolean {
    return words.length === 0
      ? row.category === this.category
      : rowMatches(row, words, searchExtra(row, this.#ctx));
  }

  /** The rows of the page that are shown now. */
  #rowsNow(words: readonly string[]): SettingRow[] {
    return visibleRows(this.#ctx).filter((row) => this.#lists(row, words));
  }

  /** Builds the page again: the category, or the search's results. */
  renderContent(): void {
    const words = queryWords(this.query);
    if (words.length > 0) {
      // Also for a row that is not shown yet: what is loaded may say that it is.
      const matching = SETTING_ROWS.filter((row) => this.#lists(row, words));
      for (const category of new Set(matching.map((row) => row.category))) this.#load(category);
    }
    const found = this.#rowsNow(words);
    this.#shown = idsOf(found);
    const counts = new Map<SettingsCategory, number>();
    if (words.length > 0)
      for (const row of found) counts.set(row.category, (counts.get(row.category) ?? 0) + 1);
    this.#renderNav(words, counts);
    const children: HTMLElement[] = [];
    if (words.length > 0) {
      children.push(
        el('h2', { text: 'Search results' }),
        el('p', {
          class: 'settings__lead',
          attrs: { 'data-field': 'search-count' },
          text: `${found.length} setting${found.length === 1 ? '' : 's'} matching “${this.query.trim()}” in every category.`,
        }),
      );
      if (found.length === 0) {
        children.push(
          el('p', {
            class: 'settings__none faint',
            text: 'No settings match. Try “fps”, “keychain”, “lazer” or “blur”.',
          }),
        );
      }
      let shown: SettingsCategory | null = null;
      for (const row of found) {
        if (row.category !== shown) {
          shown = row.category;
          const link = el('button', {
            class: 'settings__group link-btn',
            text: CATEGORY_INFO[row.category].title,
            attrs: { type: 'button', 'data-result-category': row.category },
          });
          const target = row.category;
          link.addEventListener('click', () => this.show(target));
          children.push(link);
        }
        children.push(this.#rowElement(row, words));
      }
    } else {
      const info = CATEGORY_INFO[this.category];
      children.push(
        el('h2', { text: info.title }),
        el('p', { class: 'settings__lead', text: info.lead }),
        this.#intro,
      );
      this.#intro.replaceChildren();
      this.#showIntro();
      let group: string | undefined;
      for (const row of found) {
        if (row.group !== undefined && row.group !== group) {
          group = row.group;
          const heading = el('div', {
            class: 'section-label settings__section',
            text: row.group,
          });
          if (row.groupTip !== undefined) heading.dataset.tip = row.groupTip;
          children.push(heading);
        }
        children.push(this.#rowElement(row, words));
      }
    }
    this.page.dataset.category = words.length > 0 ? 'search' : this.category;
    keepingFocus(this.page, () => this.page.replaceChildren(...children), KEEP_FOCUS);
  }

  /** Puts in what the category shows under its lead, or takes it out; what stays is not built again. */
  #showIntro(): void {
    const intro = CATEGORY_INTROS[this.category];
    const shown = intro?.shown(this.#ctx) === true;
    if (shown === (this.#intro.firstChild !== null)) return;
    this.#intro.replaceChildren(...(shown ? [intro.build()] : []));
  }

  /** Builds one row again, in place, keeping the focus where it was. */
  refreshRow(id: string): void {
    if (this.#ctx.signal.aborted) return;
    if (this.#press.held()) {
      this.#heldRows.add(id);
      return;
    }
    // What a row says of itself can decide whether another row is shown.
    if (idsOf(this.#rowsNow(queryWords(this.query))) !== this.#shown) {
      const list = openSelectIn(this.page);
      this.renderContent();
      list?.();
      return;
    }
    const current = this.page.querySelector<HTMLElement>(`[data-setting="${id}"]`);
    const row = SETTING_ROWS.find((candidate) => candidate.id === id);
    if (!current || !row) return;
    // A list open in the row stays open in the row drawn in its place (a measuring that ends while
    // the user is choosing must not close it). A field of the row being typed in keeps the focus.
    const carry = openSelectIn(this.page);
    keepingFocus(
      this.page,
      () => {
        current.replaceWith(this.#rowElement(row, queryWords(this.query)));
        carry?.();
      },
      KEEP_FOCUS,
    );
    this.#showIntro();
  }

  /** Shows `next` (the search is cleared). */
  show(next: SettingsCategory): void {
    this.category = next;
    this.#remember(next);
    this.query = '';
    this.search.value = '';
    this.content.scrollTop = 0;
    this.renderContent();
    this.nav
      .querySelector<HTMLElement>(`[data-category="${next}"]`)
      ?.focus({ preventScroll: true });
    this.#load(next, true);
  }

  /** Clears the search box and shows the category again. */
  clearSearch(): void {
    this.search.value = '';
    this.query = '';
    this.renderContent();
  }
}
