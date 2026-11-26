/**
 * The manual: a drawer at the right edge with every help topic, grouped in
 * chapters, a table of contents and a search that hides the sections without
 * the words and marks them in the rest. The "?" popovers open it at their
 * topic, which is scrolled to and briefly highlighted.
 *
 * The drawer is not modal: the screen stays usable beside it. While it is
 * open, `<body data-manual="open">` lets a screen make room for it (the width
 * is `--manual-width`). Esc or Shift+Esc closes it (the first Esc only
 * empties a search that has text); keys typed into its controls, and Space and
 * Enter anywhere in it, stay in it; other keys go on to the screen's shortcuts.
 */

import { el } from '../dom.ts';
import { controlUsesKey } from '../keys/control-keys.ts';
import { icon } from '../ui/icons.ts';
import { highlightPieces, queryWords, searchTopics } from './search.ts';
import { joinKeys, toggleShortcutSheet } from './shortcut-sheet.ts';
import {
  currentShortcutOverrides,
  currentTimelineKeymap,
  matchCommonShortcut,
  rowLabels,
  shortcutGroups,
  shortcutLabel,
} from '../keys/shortcuts.ts';
import type { HelpScreen, ShortcutOverrides } from '../keys/shortcuts.ts';
import type { KeymapPreset } from '../keys/timeline-keys.ts';
import { manualUrl } from './manual-links.ts';
import { HELP_CHAPTERS, HELP_TOPICS, SHORTCUTS_TOPIC } from './topics.ts';
import type { HelpTopic } from './topics.ts';

/** How long a section opened from a "?" stays highlighted, in ms. */
const FLASH_MS = 1600;

/** The manual's anchor for topic `id`. */
function sectionId(id: string): string {
  return `manual-${id}`;
}

/** Text the manual shows under a topic beyond its body, for the search. */
function extraText(topic: HelpTopic): string {
  if (topic.id !== SHORTCUTS_TOPIC) return '';
  return shortcutGroups(null)
    .flatMap((table) => [
      table.title,
      ...table.rows.flatMap((row) => [...rowLabels(row), row.text]),
    ])
    .join('\n');
}

/** A piece of text the search marks words in. */
interface Marked {
  readonly element: HTMLElement;
  readonly text: string;
}

interface Section {
  readonly topic: HelpTopic;
  readonly element: HTMLElement;
  readonly tocEntry: HTMLElement;
  readonly marked: readonly Marked[];
}

class Manual {
  readonly element: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly count: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly sections: Section[] = [];
  private readonly chapters: { element: HTMLElement; toc: HTMLElement; sections: Section[] }[] = [];
  /** What had the focus before the manual took it, to give it back on closing. */
  private returnFocus: HTMLElement | null = null;
  private flashTimer = 0;

  constructor() {
    const close = el(
      'button',
      {
        class: 'icon-btn icon-btn--sm',
        attrs: {
          type: 'button',
          'aria-label': 'Close the manual',
          'data-tip': 'Close',
          'data-kbd': 'Esc',
          'data-manual': 'close',
        },
      },
      [icon('x')],
    );
    close.addEventListener('click', () => this.close());
    const shortcuts = el(
      'button',
      {
        class: 'btn btn--ghost btn--sm',
        attrs: {
          type: 'button',
          'data-tip': 'Keyboard shortcuts',
          'data-kbd': shortcutLabel('common.shortcuts'),
          'data-manual': 'shortcuts',
        },
      },
      ['Shortcuts'],
    );
    shortcuts.addEventListener('click', () => openShortcuts(null));

    this.search = el('input', {
      attrs: {
        type: 'search',
        placeholder: 'Search the manual…',
        'aria-label': 'Search the manual',
        'data-manual': 'search',
      },
    });
    this.search.addEventListener('input', () => this.render());
    this.count = el('p', {
      class: 'manual__count faint',
      attrs: { 'aria-live': 'polite', 'data-manual': 'count' },
    });
    this.empty = el('p', { class: 'manual__empty faint', text: 'No matching sections.' });
    this.empty.hidden = true;

    const toc = el('nav', { class: 'manual__toc', attrs: { 'aria-label': 'Contents' } });
    const body = el('div', { class: 'manual__body' });
    for (const chapter of HELP_CHAPTERS) {
      const topics = HELP_TOPICS.filter((topic) => topic.screen === chapter.screen);
      if (topics.length === 0) continue;
      const sections = topics.map((topic) => this.section(topic));
      const tocList = el(
        'ul',
        {},
        sections.map((section) => section.tocEntry),
      );
      const tocChapter = el('div', { class: 'manual__toc-chapter' }, [
        el('h3', { class: 'section-label', text: chapter.title }),
        tocList,
      ]);
      const element = el(
        'div',
        { class: 'manual__chapter', attrs: { 'data-chapter': chapter.screen } },
        [el('h2', { text: chapter.title }), ...sections.map((section) => section.element)],
      );
      toc.append(tocChapter);
      body.append(element);
      this.sections.push(...sections);
      this.chapters.push({ element, toc: tocChapter, sections });
    }
    body.append(this.empty);

    this.element = el(
      'aside',
      { class: 'manual', attrs: { 'aria-label': 'Manual', 'data-manual': 'drawer' } },
      [
        el('div', { class: 'manual__head' }, [
          icon('circle-help'),
          el('h2', { text: 'Manual' }),
          shortcuts,
          close,
        ]),
        el('div', { class: 'manual__find' }, [
          el('div', { class: 'input' }, [this.search]),
          this.count,
        ]),
        el('div', { class: 'manual__scroll' }, [toc, body]),
      ],
    );
    this.element.hidden = true;
    this.element.addEventListener('keydown', (event) => this.onKey(event));
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  /** Opens the manual, at topic `topicId` when given (else with the focus on the search). */
  open(topicId: string | null): void {
    if (!this.isOpen) {
      const active = document.activeElement;
      this.returnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
      if (!this.element.isConnected) document.body.append(this.element);
      this.element.hidden = false;
      document.body.dataset.manual = 'open';
    }
    const section =
      topicId === null ? undefined : this.sections.find((s) => s.topic.id === topicId);
    if (!section) {
      this.search.focus();
      this.search.select();
      return;
    }
    this.search.value = '';
    this.render();
    section.element.scrollIntoView({ block: 'start' });
    section.element.focus({ preventScroll: true });
    for (const other of this.sections) other.element.classList.remove('is-flash');
    section.element.classList.add('is-flash');
    window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(
      () => section.element.classList.remove('is-flash'),
      FLASH_MS,
    );
  }

  close(): void {
    if (!this.isOpen) return;
    this.element.hidden = true;
    delete document.body.dataset.manual;
    const target = this.returnFocus;
    this.returnFocus = null;
    if (target?.isConnected && this.element.contains(document.activeElement)) target.focus();
    else if (this.element.contains(document.activeElement))
      (document.activeElement as HTMLElement).blur();
  }

  private onKey(event: KeyboardEvent): void {
    const target = event.target as Element | null;
    if (target?.closest?.('.menu')) return;
    const action = event.repeat ? null : matchCommonShortcut(event, target);
    if (action === 'close') {
      event.stopPropagation();
      event.preventDefault();
      if (target === this.search && this.search.value !== '') {
        this.search.value = '';
        this.render();
      } else {
        this.close();
      }
    } else if (action === 'shortcuts') {
      event.stopPropagation();
      event.preventDefault();
      openShortcuts(null);
    } else if (controlUsesKey(target, event.key) || event.key === ' ' || event.key === 'Enter') {
      // Space and Enter act on what has the focus in the drawer (a button or a link is
      // activated, a section scrolls); they must not also play or pause the screen behind.
      event.stopPropagation();
    }
  }

  private section(topic: HelpTopic): Section {
    const heading = el('h3', {});
    const items = (topic.list ?? []).map(() => el('li', {}));
    const paragraphs = topic.body.map(() => el('p', {}));
    const marked: Marked[] = [
      { element: heading, text: topic.title },
      ...items.map((element, i) => ({ element, text: topic.list![i]! })),
      ...paragraphs.map((element, i) => ({ element, text: topic.body[i]! })),
    ];
    const children: HTMLElement[] = [
      heading,
      ...(items.length === 0 ? [] : [el('ul', {}, items)]),
      ...paragraphs,
    ];
    if (topic.id === SHORTCUTS_TOPIC) {
      for (const table of shortcutGroups(null)) {
        const title = el('h4', { class: 'section-label' });
        marked.push({ element: title, text: table.title });
        const list = el('dl', { class: 'shortcut-list' });
        for (const row of table.rows) {
          const text = el('dd', {});
          marked.push({ element: text, text: row.text });
          list.append(el('dt', {}, joinKeys(rowLabels(row))), text);
        }
        children.push(title, list);
      }
    }
    children.push(
      el('p', { class: 'manual__online' }, [
        el('a', {
          text: 'Read online →',
          attrs: {
            href: manualUrl(topic.id, topic.screen),
            target: '_blank',
            rel: 'noreferrer',
            'data-manual-online': topic.id,
          },
        }),
      ]),
    );
    const element = el(
      'section',
      {
        class: 'manual__section',
        attrs: { id: sectionId(topic.id), tabindex: '-1', 'data-topic': topic.id },
      },
      children,
    );
    const link = el('a', { text: topic.title, attrs: { href: `#${sectionId(topic.id)}` } });
    link.addEventListener('click', (event) => {
      event.preventDefault();
      element.scrollIntoView({ block: 'start' });
      element.focus({ preventScroll: true });
    });
    return { topic, element, tocEntry: el('li', {}, [link]), marked };
  }

  /** Shows the sections the search finds, with its words marked. */
  render(): void {
    const query = this.search.value;
    const words = queryWords(query);
    const found = new Set(searchTopics(HELP_TOPICS, query, extraText).map((topic) => topic.id));
    for (const section of this.sections) {
      const shown = found.has(section.topic.id);
      section.element.hidden = !shown;
      section.tocEntry.hidden = !shown;
      for (const { element, text } of section.marked) {
        element.replaceChildren(
          ...highlightPieces(text, words).map((piece) =>
            piece.hit ? el('mark', { text: piece.text }) : piece.text,
          ),
        );
      }
    }
    for (const chapter of this.chapters) {
      const shown = chapter.sections.some((section) => !section.element.hidden);
      chapter.element.hidden = !shown;
      chapter.toc.hidden = !shown;
    }
    this.empty.hidden = found.size > 0;
    this.count.textContent =
      words.length === 0 ? '' : `${found.size} matching section${found.size === 1 ? '' : 's'}`;
  }
}

let manual: Manual | null = null;
/** The rebound keys and the key set the manual's text was written with. */
let manualKeys: ShortcutOverrides | null = null;
let manualKeymap: KeymapPreset | null = null;

function theManual(): Manual {
  // Rebound keys or another key set rewrite the lists and the topics that name keys; a manual that
  // is open stays as it is until it is closed.
  if (
    manual !== null &&
    !manual.isOpen &&
    (manualKeys !== currentShortcutOverrides() || manualKeymap !== currentTimelineKeymap())
  ) {
    manual.element.remove();
    manual = null;
  }
  if (manual === null) {
    manualKeys = currentShortcutOverrides();
    manualKeymap = currentTimelineKeymap();
    manual = new Manual();
    manual.render();
  }
  return manual;
}

/**
 * Opens the manual, scrolled to topic `topicId` when given. Whatever screen is
 * showing stays as it is.
 */
export function openManual(topicId: string | null = null): void {
  theManual().open(topicId);
}

/**
 * Shows the shortcut list (or closes it when open): for `screen`, its keys and
 * the ones that work everywhere; for null, every screen's. A screen opens it
 * on the key `COMMON_SHORTCUTS` binds to `'shortcuts'` (F1):
 * `matchCommonShortcut(event, target) === 'shortcuts'`.
 */
export function openShortcuts(screen: HelpScreen | null): void {
  toggleShortcutSheet(screen, () => openManual());
}
