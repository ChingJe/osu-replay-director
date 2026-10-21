/**
 * Auto's cursor in the player: the cursor style menu and the "Auto options"
 * button of the top bar, the natural cursor's panel they open, and the
 * regeneration of the play whenever a choice changes. Changes come fast
 * while a slider is dragged: they are gathered for `SETTLE_MS`, and while
 * the frames for one choice are worked out (in a worker, see
 * `AutoGenerator`) newer changes wait for it and only the latest is played.
 */

import { AUTO_CURSOR_STYLES } from '@ord/core';
import type { AutoCursorStyle, GameFrame } from '@ord/core';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';
import type { AutoChoice } from './auto-frames.ts';
import type { AutoGenerator } from './auto-generator.ts';
import { LatestRun } from './latest-run.ts';
import { NATURAL_PANEL_ID, NaturalPanel } from './natural-panel.ts';
import type { NaturalSettings } from './natural-panel.ts';

/** Real ms without a change before the play is regenerated. */
const SETTLE_MS = 150;

const STYLE_LABELS: Record<AutoCursorStyle, string> = {
  natural: 'Natural',
  lazer: 'lazer',
  dancer: 'Dancer',
};

/** Auto's cursor as remembered: the style and the natural cursor's settings. */
export interface AutoCursorChoice {
  readonly style: AutoCursorStyle;
  readonly natural: NaturalSettings;
}

export interface AutoOptionsConfig {
  readonly choice: AutoCursorChoice;
  readonly generator: AutoGenerator;
  /** The choice changed (to remember it). */
  onChoice(choice: AutoCursorChoice): void;
  /** Frames for the latest choice are ready to play. */
  onFrames(frames: GameFrame[]): void;
  /** The panel opened or closed (the picture's area changes). */
  onPanel(open: boolean): void;
}

export function autoChoiceOf(choice: AutoCursorChoice): AutoChoice {
  const { keys, seed, tuning } = choice.natural;
  return { style: choice.style, keys, seed, tuning };
}

export class AutoOptions {
  /** The top bar's controls. */
  readonly controls: readonly HTMLElement[];
  /** Where the panel shows (`data-open` while it does). */
  readonly host: HTMLElement;
  private readonly config: AutoOptionsConfig;
  private readonly cursorSelect: Select<AutoCursorStyle>;
  private readonly button: HTMLButtonElement;
  private readonly panel: NaturalPanel;
  private choice: AutoCursorChoice;
  private readonly regeneration: LatestRun<{ frames: GameFrame[]; ms: number }>;
  private open = false;
  private timer = 0;

  constructor(config: AutoOptionsConfig) {
    this.config = config;
    this.choice = config.choice;
    this.cursorSelect = new Select<AutoCursorStyle>({
      label: "Auto's cursor",
      prefix: 'Cursor',
      small: true,
      name: 'player-cursor',
      options: AUTO_CURSOR_STYLES.map((value) => ({ value, label: STYLE_LABELS[value] })),
      value: this.choice.style,
      onChange: (style) => this.change({ ...this.choice, style }),
    });
    this.button = el(
      'button',
      {
        class: 'btn btn--sm',
        attrs: {
          type: 'button',
          'aria-expanded': 'false',
          'aria-controls': NATURAL_PANEL_ID,
          'data-tip': 'Options of the natural cursor',
          'data-player': 'auto-options',
        },
      },
      [icon('sliders-horizontal'), 'Auto options'],
    );
    this.button.addEventListener('click', () => {
      this.setOpen(!this.open);
      // The panel is elsewhere in the page: the keyboard goes along with it.
      if (this.open) this.panel.focus();
    });
    this.panel = new NaturalPanel({
      settings: this.choice.natural,
      onChange: (natural) => this.change({ ...this.choice, natural }),
      onClose: () => {
        this.setOpen(false);
        this.button.focus();
      },
    });
    this.host = el('div', { class: 'natural-panel-host' }, [this.panel.element]);
    this.controls = [this.cursorSelect.element, this.button];
    this.regeneration = new LatestRun(
      async () => {
        const started = performance.now();
        const frames = await config.generator.generate(autoChoiceOf(this.choice));
        return { frames, ms: Math.round(performance.now() - started) };
      },
      ({ frames, ms }) => {
        this.config.onFrames(frames);
        this.panel.setStatus(`Updated in ${ms} ms`);
        this.host.dataset.updateMs = String(ms);
        delete this.host.dataset.updateFailed;
      },
      (error) => {
        // The play keeps the frames it had; the next change tries again.
        console.error('Auto could not be regenerated', error);
        this.panel.setStatus('Could not update the play; change an option to try again.');
        this.host.dataset.updateFailed = '';
      },
    );
    this.syncButton();
  }

  setOpen(open: boolean): void {
    const shown = open && this.choice.style === 'natural';
    if (shown === this.open) return;
    this.open = shown;
    this.button.setAttribute('aria-expanded', String(shown));
    this.host.toggleAttribute('data-open', shown);
    this.config.onPanel(shown);
  }

  dispose(): void {
    this.regeneration.dispose();
    clearTimeout(this.timer);
    this.cursorSelect.destroy();
    this.panel.destroy();
  }

  private change(choice: AutoCursorChoice): void {
    this.choice = choice;
    this.config.onChoice(choice);
    this.syncButton();
    clearTimeout(this.timer);
    // Frames still being worked out are for an older choice: never play them.
    this.regeneration.invalidate();
    this.panel.setStatus('Updating…');
    this.timer = window.setTimeout(() => this.regeneration.request(), SETTLE_MS);
  }

  /** The options only belong to the natural cursor: the button shows with it alone. */
  private syncButton(): void {
    const natural = this.choice.style === 'natural';
    this.button.hidden = !natural;
    if (!natural) this.setOpen(false);
  }
}
