/**
 * Auto in the player and in the studio: its mods and speed (shown only: the library chooses what a
 * new project starts with, a project keeps its own), the cursor style menu and the "Auto options"
 * button of the top bar, the natural cursor's panel they open, and the regeneration of the play
 * whenever a choice changes. Changes come fast while a slider is dragged: they are gathered for
 * `SETTLE_MS`, and while the frames for one choice are worked out (in a worker, see
 * `AutoGenerator`) newer changes wait for it and only the latest is played.
 */

import { AUTO_CURSOR_STYLES } from '@ord/core';
import type { AutoCursorStyle, GameFrame } from '@ord/core';
import { el } from '../dom.ts';
import { withNaturalPart } from '../prefs/prefs.ts';
import type { AutoSettings } from '../prefs/prefs.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';
import type { AutoGenerator } from '../playback/auto-generator.ts';
import { autoModsText } from '../playback/auto-play.ts';
import { LatestRun } from './latest-run.ts';
import { NATURAL_PANEL_ID, NaturalPanel } from './natural-panel.ts';

/** Real ms without a change before the play is regenerated. */
const SETTLE_MS = 150;

const STYLE_LABELS: Record<AutoCursorStyle, string> = {
  natural: 'Natural',
  lazer: 'lazer',
  dancer: 'Dancer',
};

export interface AutoOptionsConfig {
  readonly settings: AutoSettings;
  readonly generator: AutoGenerator;
  /** The settings changed (to remember them). */
  onChange(settings: AutoSettings): void;
  /** Frames for the latest choice are ready to play. */
  onFrames(frames: GameFrame[]): void;
  /** The panel opened or closed (the picture's area changes). */
  onPanel(open: boolean): void;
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
  private settings: AutoSettings;
  private readonly regeneration: LatestRun<{ frames: GameFrame[]; ms: number }>;
  private open = false;
  private timer = 0;

  constructor(config: AutoOptionsConfig) {
    this.config = config;
    this.settings = config.settings;
    this.cursorSelect = new Select<AutoCursorStyle>({
      label: "Auto's cursor",
      prefix: 'Cursor',
      small: true,
      name: 'player-cursor',
      options: AUTO_CURSOR_STYLES.map((value) => ({ value, label: STYLE_LABELS[value] })),
      value: this.settings.cursor.style,
      onChange: (style) =>
        this.change({ ...this.settings, cursor: { ...this.settings.cursor, style } }),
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
      settings: this.settings,
      onChange: (part) => this.change(withNaturalPart(this.settings, part)),
      onClose: () => {
        this.setOpen(false);
        this.button.focus();
      },
    });
    this.host = el('div', { class: 'natural-panel-host' }, [this.panel.element]);
    const mods = el(
      'span',
      {
        class: 'badge',
        attrs: {
          tabindex: '0',
          'data-tip':
            "Auto's mods and speed. The library's Auto tab sets them for the playback screen and for new projects; a project keeps its own",
          'data-player': 'auto-mods',
        },
      },
      [autoModsText(this.settings.mods)],
    );
    this.controls = [mods, this.cursorSelect.element, this.button];
    this.regeneration = new LatestRun(
      async () => {
        const started = performance.now();
        const frames = await config.generator.generate(this.settings.cursor);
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

  /** The settings the play is shown and worked out with now. */
  get current(): AutoSettings {
    return this.settings;
  }

  setOpen(open: boolean): void {
    const shown = open && this.settings.cursor.style === 'natural';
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

  /**
   * Shows and plays `settings`, which something else set (an undo of the project's, a layout
   * preset applied to it): the menu, the panel and the play follow. Nothing when they are these
   * already.
   */
  apply(settings: AutoSettings): void {
    if (JSON.stringify(settings) === JSON.stringify(this.settings)) return;
    this.settings = settings;
    this.cursorSelect.setValue(settings.cursor.style);
    this.panel.setSettings(settings);
    this.syncButton();
    this.regenerate();
  }

  private change(settings: AutoSettings): void {
    this.settings = settings;
    this.config.onChange(settings);
    this.syncButton();
    this.regenerate();
  }

  /** Works the play out again for the settings, once they have settled. */
  private regenerate(): void {
    clearTimeout(this.timer);
    // Frames still being worked out are for older settings: never play them.
    this.regeneration.invalidate();
    this.panel.setStatus('Updating…');
    this.timer = window.setTimeout(() => this.regeneration.request(), SETTLE_MS);
  }

  /** The options only belong to the natural cursor: the button shows with it alone. */
  private syncButton(): void {
    const natural = this.settings.cursor.style === 'natural';
    this.button.hidden = !natural;
    if (!natural) this.setOpen(false);
  }
}
