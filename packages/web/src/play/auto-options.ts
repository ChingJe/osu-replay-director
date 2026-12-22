/**
 * Auto in the player and in the studio: its mods and speed (a label in the player; the studio's
 * `Mods` button changes the project's, see `AutoModsControl`), the cursor style menu and the "Auto
 * options" button of the top bar, the natural cursor's panel they open, and the regeneration of the play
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
import { AutoModsControl } from './auto-mods-control.ts';
import type { AutoModsControlConfig } from './auto-mods-control.ts';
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
  onDrag(settings: AutoSettings | null): void;
  /** The studio's Mods picker applied other mods (settings with them): the project's, as a step of its own. */
  onMods(settings: AutoSettings): void;
  /** What the Mods picker compares and measures with. */
  readonly picker: Pick<AutoModsControlConfig, 'base' | 'beatmap' | 'video'>;
  /** Frames for the latest choice are ready to play. */
  onFrames(frames: GameFrame[]): void;
  /** The panel opened or closed (the picture's area changes). */
  onPanel(open: boolean): void;
}

/**
 * What a play shown with `current` needs to show `next`: nothing when they are the same; the
 * cursor worked out again when only the cursor differs; and, when the mods differ, nothing here:
 * the mods are part of what the playback is loaded with, so it is loaded again, and working the
 * cursor out with the old mods would only waste the time.
 */
export function autoChange(
  current: AutoSettings,
  next: AutoSettings,
): 'none' | 'regenerate' | 'reload' {
  if (JSON.stringify(current.mods) !== JSON.stringify(next.mods)) return 'reload';
  return JSON.stringify(current) === JSON.stringify(next) ? 'none' : 'regenerate';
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
  private readonly modsControl: AutoModsControl;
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
      tip: 'Cursor: how Auto moves it',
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
          'aria-label': 'Auto options',
          'data-tip': 'Auto options: how the natural cursor moves',
          'data-player': 'auto-options',
        },
      },
      [icon('sliders-horizontal'), el('span', { text: 'Auto options' })],
    );
    this.button.addEventListener('click', () => {
      this.setOpen(!this.open);
      // The panel is elsewhere in the page: the keyboard goes along with it.
      if (this.open) this.panel.focus();
    });
    this.panel = new NaturalPanel({
      settings: this.settings,
      onChange: (part) => this.change(withNaturalPart(this.settings, part)),
      onDrag: (part) => {
        // Taken back: `apply` brings the settings the project has.
        if (part === null) config.onDrag(null);
        else this.change(withNaturalPart(this.settings, part), (next) => config.onDrag(next));
      },
      onClose: () => {
        this.setOpen(false);
        this.button.focus();
      },
    });
    this.host = el('div', { class: 'natural-panel-host' }, [this.panel.element]);
    this.modsControl = new AutoModsControl({
      ...config.picker,
      mods: this.settings.mods,
      onApply: (mods) => config.onMods({ ...this.settings, mods }),
    });
    this.controls = [this.modsControl.element, this.cursorSelect.element, this.button];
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

  /** The studio opened or closed: its top bar has the Mods button, the player's a label. */
  setStudio(open: boolean): void {
    this.modsControl.setStudio(open);
  }

  dispose(): void {
    this.regeneration.dispose();
    clearTimeout(this.timer);
    this.modsControl.dispose();
    this.cursorSelect.destroy();
    this.panel.destroy();
  }

  /**
   * Shows and plays `settings`, which something else set (an undo of the project's, a layout
   * preset applied to it): the menu, the panel and the play follow. Nothing when they are these
   * already, and nothing when the mods are not the ones this play was loaded with: the playback
   * is loaded again for those, and working the cursor out here would use the old mods.
   */
  apply(settings: AutoSettings): void {
    if (autoChange(this.settings, settings) !== 'regenerate') return;
    this.settings = settings;
    this.cursorSelect.setValue(settings.cursor.style);
    this.panel.setSettings(settings);
    this.syncButton();
    this.regenerate();
  }

  private change(
    settings: AutoSettings,
    tell: (settings: AutoSettings) => void = (next) => this.config.onChange(next),
  ): void {
    const played = autoChange(this.settings, settings) === 'none';
    this.settings = settings;
    tell(settings);
    this.syncButton();
    // A slider let go: the play follows its last move already.
    if (played) return;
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
