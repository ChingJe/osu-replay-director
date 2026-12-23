/**
 * The thumbnail editor's YouTube tab: the templates of the video's YouTube title and
 * description, filled in with the thumbnail's data as they are typed, with YouTube's limits
 * counted, what YouTube refuses and the unknown tokens told, the tokens to insert at the caret,
 * and buttons that copy the text filled in. Nothing is uploaded: the user pastes the text into
 * YouTube.
 *
 * A template is kept (one step of the project's history) when its field is left (or Enter is
 * pressed in the title) or a token is inserted, as the inspector's text fields are; what is typed
 * in between is only shown. The tab is built once and updated in place, so that drawing it again
 * never takes a field from under the caret nor puts back what the field had before the text
 * being typed. Copying waits for the thumbnail's data: without it, the text lacks its values.
 */

import { LAYOUT_PRESET_LIMITS, tokensFor, youtubeText } from '@ord/core';
import type { TextValues, YoutubeTemplates, YoutubeText } from '@ord/core';
import { el } from '../dom.ts';
import { helpButton } from '../help/help-button.ts';
import { icon } from '../ui/icons.ts';
import type { IconName } from '../ui/icons.ts';
import type { ToastKind } from '../messages.ts';
import { keepingFocus } from '../ui/keep-focus.ts';
import { holdWhilePressed } from '../ui/press-hold.ts';
import type { PressHold } from '../ui/press-hold.ts';
import { unknownTokenWarning } from './tokens.ts';
import { formatCount } from '../text-format.ts';

type Field = keyof YoutubeTemplates;

export interface YoutubePanelConfig {
  /** The templates as the project keeps them. */
  templates(): Readonly<YoutubeTemplates>;
  /** The values the thumbnail is drawn with (its source's, with those typed in). */
  values(): TextValues;
  /** Whether those values are being read, could not be, or are there. */
  data(): 'reading' | 'failed' | 'ready';
  /** Keeps `text` as the template `field`: one step of the history. */
  commit(field: Field, text: string): void;
  toast(message: string, kind?: ToastKind): void;
  /** The line about the website's data the templates lack; null when there is none. */
  line(): HTMLElement | null;
}

/** What each field is called, and its copy button. */
const NAMES: Readonly<Record<Field, { label: string; copy: string; copied: string }>> = {
  title: { label: 'Title template', copy: 'Copy title', copied: 'Title copied' },
  description: {
    label: 'Description template',
    copy: 'Copy description',
    copied: 'Description copied',
  },
};

/** A field's controls: the template, the text filled in, its warnings and its counter. */
interface FieldView {
  readonly input: HTMLInputElement | HTMLTextAreaElement;
  readonly copy: HTMLButtonElement;
  readonly preview: HTMLElement;
  readonly unknown: HTMLElement;
  readonly count: HTMLElement;
  readonly over: HTMLElement;
}

function note(name: IconName, text: string, kind: 'info' | 'warning'): HTMLElement {
  return el('div', { class: `thumb-yt-note thumb-yt-note--${kind}` }, [
    icon(name, 'sm'),
    el('span', { text }),
  ]);
}

export class YoutubePanel {
  readonly element: HTMLElement;
  private readonly config: YoutubePanelConfig;
  private readonly fields: Record<Field, FieldView>;
  private readonly brackets: HTMLElement;
  private readonly website = el('div');
  /** What is said while the thumbnail's data is read, or when it could not be. */
  private readonly status: HTMLElement;
  /** The field a token goes into: the one last typed in. */
  private last: Field = 'title';
  private readonly press: PressHold;

  constructor(config: YoutubePanelConfig) {
    this.config = config;
    const title = this.field('title');
    const description = this.field('description');
    this.fields = { title: title.view, description: description.view };
    this.brackets = note(
      'triangle-alert',
      'YouTube does not allow < or > in titles and descriptions.',
      'warning',
    );
    this.brackets.dataset.yt = 'brackets';
    this.status = el('div', { class: 'thumb-yt-note', attrs: { 'data-yt': 'status' } });
    const tokens = tokensFor('youtube').map((token) => {
      const chip = el('button', {
        class: 'thumb-yt-token',
        text: `{${token}}`,
        attrs: { type: 'button', 'data-yt-token': token },
      });
      // The field keeps the focus (and its caret) while a token is clicked.
      chip.addEventListener('mousedown', (event) => event.preventDefault());
      chip.addEventListener('click', () => this.insert(`{${token}}`));
      return chip;
    });
    this.element = el('div', { class: 'thumb-yt', attrs: { 'data-thumb': 'youtube' } }, [
      this.website,
      note(
        'info',
        'The app never uploads anything. Export the thumbnail, then copy these into YouTube Studio yourself.',
        'info',
      ),
      this.status,
      title.element,
      description.element,
      this.brackets,
      el('div', { class: 'thumb-yt-head' }, [
        el('span', { text: 'Tokens' }),
        el('span', { class: 'faint', text: 'click to insert into the last field you edited' }),
      ]),
      el('div', { class: 'thumb-yt-tokens' }, tokens),
      note(
        'info',
        'Both templates are saved with the thumbnail style in the layout preset, so every video from that layout preset gets the same format.',
        'info',
      ),
    ]);
    this.press = holdWhilePressed(this.element, () => this.drawLine());
    this.update();
  }

  private field(name: Field): { element: HTMLElement; view: FieldView } {
    const { label, copy } = NAMES[name];
    const attrs = {
      spellcheck: 'false',
      'aria-label': label,
      'data-yt': name,
      maxlength: String(
        name === 'title'
          ? LAYOUT_PRESET_LIMITS.youtubeTitle
          : LAYOUT_PRESET_LIMITS.youtubeDescription,
      ),
    };
    const input =
      name === 'title'
        ? el('input', { attrs: { ...attrs, type: 'text' } })
        : el('textarea', { class: 'studio-textarea', attrs: { ...attrs, rows: '9' } });
    // The keys typed are the field's, never the player's or the studio's; Enter keeps a title.
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (name === 'title' && (event as KeyboardEvent).key === 'Enter') this.keep(name);
    });
    input.addEventListener('focus', () => (this.last = name));
    // A title is one line, as YouTube's: its field (of one line) drops line breaks pasted in.
    input.addEventListener('input', () => this.show());
    // Kept when the field is left: `change` does not tell of every edit (it compares with the
    // text the field had when it was focused, which a token inserted since does not move).
    input.addEventListener('blur', () => {
      this.keep(name);
      // In a task of its own: at `blur` the focus has not reached where it goes.
      setTimeout(() => this.drawLine());
    });
    const preview = el('div', {
      class: `thumb-yt-preview thumb-yt-preview--${name}`,
      attrs: { 'data-yt-preview': name },
    });
    const unknown = el('p', { class: 'thumb-hint thumb-warn', attrs: { 'data-yt-unknown': name } });
    const count = el('span', { class: 'thumb-yt-count', attrs: { 'data-yt-count': name } });
    const over = el('span', { class: 'thumb-yt-over', attrs: { 'data-yt-over': name } });
    const copyButton = el(
      'button',
      { class: 'btn btn--sm btn--ghost', attrs: { type: 'button', 'data-yt-copy': name } },
      [icon('copy', 'sm'), copy],
    );
    copyButton.addEventListener('click', () => void this.copy(name));
    const head = el('div', { class: 'thumb-yt-head' }, [
      el('span', { text: label }),
      name === 'title' ? helpButton('youtube-text') : null,
    ]);
    const box = el('label', { class: `input input--sm${name === 'title' ? '' : ' studio-area'}` }, [
      input,
    ]);
    const counter = el('div', { class: 'thumb-yt-counter' }, [count, over, copyButton]);
    return {
      element: el('div', { class: 'thumb-yt-field' }, [head, box, preview, unknown, counter]),
      view: { input, copy: copyButton, preview, unknown, count, over },
    };
  }

  /**
   * The project changed (or its data): each field not being typed in shows its template as kept,
   * and the text filled in is shown again.
   */
  update(): void {
    this.drawLine();
    const templates = this.config.templates();
    for (const name of ['title', 'description'] as const) {
      const { input } = this.fields[name];
      if (document.activeElement !== input && input.value !== templates[name]) {
        input.value = templates[name];
      }
    }
    this.show();
  }

  /** Not while a template is typed in or a button pressed: what is under the line would move. */
  private drawLine(): void {
    const focused = document.activeElement;
    const typing = focused === this.fields.title.input || focused === this.fields.description.input;
    if (typing || this.press.held()) return;
    const line = this.config.line();
    keepingFocus(this.website, () => this.website.replaceChildren(...(line ? [line] : [])));
  }

  /** The text the fields' templates make now (what is typed, kept or not). */
  private filled(): YoutubeText {
    return youtubeText(
      { title: this.fields.title.input.value, description: this.fields.description.input.value },
      this.config.values(),
    );
  }

  private show(): void {
    const text = this.filled();
    for (const name of ['title', 'description'] as const) {
      const view = this.fields[name];
      const filled = text[name];
      view.preview.textContent = filled.text;
      const warning = unknownTokenWarning(filled.unknownTokens);
      view.unknown.textContent = warning ?? '';
      view.unknown.hidden = warning === null;
      view.count.replaceChildren(
        el('b', { text: formatCount(filled.length) }),
        ` / ${formatCount(filled.limit)} characters`,
      );
      view.count.parentElement?.classList.toggle('is-over', filled.over);
      view.over.textContent = filled.over
        ? `Over YouTube’s ${formatCount(filled.limit)}-character limit — shorten the template`
        : '';
      view.over.hidden = !filled.over;
    }
    this.brackets.hidden = !text.angleBrackets;
    const data = this.config.data();
    this.status.replaceChildren(
      icon(data === 'failed' ? 'triangle-alert' : 'clock', 'sm'),
      el('span', {
        text:
          data === 'failed'
            ? 'The thumbnail’s data could not be read, so its values are missing below; “Try again” under the canvas reads it again.'
            : 'Reading the thumbnail’s data…',
      }),
    );
    this.status.hidden = data === 'ready';
    this.status.classList.toggle('thumb-yt-note--warning', data === 'failed');
    this.status.dataset.state = data;
    this.fields.title.copy.disabled = data !== 'ready';
    this.fields.description.copy.disabled = data !== 'ready';
  }

  /** Keeps what `name`'s field has, when it is not the template kept. */
  private keep(name: Field): void {
    const value = this.fields[name].input.value;
    if (value !== this.config.templates()[name]) this.config.commit(name, value);
  }

  /** Puts `token` at the caret of the field last typed in (in place of what is selected). */
  private insert(token: string): void {
    const { input } = this.fields[this.last];
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    if (input.value.length - (end - start) + token.length > input.maxLength) {
      this.config.toast('The template is at its longest; the token was not inserted.', 'warning');
      return;
    }
    input.focus();
    input.setRangeText(token, start, end, 'end');
    this.show();
    this.keep(this.last);
  }

  private async copy(name: Field): Promise<void> {
    if (this.config.data() !== 'ready') return;
    const { text } = this.filled()[name];
    try {
      await navigator.clipboard.writeText(text);
      this.config.toast(NAMES[name].copied, 'success');
    } catch (error) {
      console.warn('The text could not be copied:', error);
      this.config.toast('Copy failed: select the preview text and copy it instead.', 'error');
    }
  }
}
