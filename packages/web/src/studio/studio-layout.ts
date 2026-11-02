/**
 * How the studio's panels are sized: the borders between the library, the monitor, the inspector
 * and the timeline are dragged (the pointer shows it, the border lights up), with a smallest size
 * for each panel, and a double-click puts a border back to its default. The sizes are kept as
 * shares of the window (`StudioLayoutPrefs`) and follow it when it is resized. One panel can take
 * the whole screen (the one under the pointer) and give it back. The grid itself is CSS
 * (`studio.css`) reading the sizes from variables on the screen.
 */

import { el } from '../dom.ts';
import type { StudioLayoutPrefs } from './layout-prefs.ts';

/** The smallest size of each panel, CSS pixels. */
export const PANEL_MIN = Object.freeze({
  /** A side panel's width. */
  side: 200,
  /** The monitor's height (its picture, its title and the controls under it). */
  monitor: 240,
  /** The timeline's height: its head, the ruler and two tracks. */
  timeline: 180,
});

/** The widest a side panel may be, as a share of the window. */
const SIDE_MAX_SHARE = 0.4;
/** What the monitor keeps of the width and the height besides its own picture, pixels. */
const MONITOR_CHROME = { width: 320, height: 130 };

type Border = 'library' | 'inspector' | 'timeline';

/** The panels the user can maximize, named as `data-maximized` has them. */
export type MaximizedPanel = 'library' | 'inspector' | 'timeline' | 'monitor';

export interface StudioLayoutConfig {
  /** The playback screen, with the panels as its children. */
  readonly screen: HTMLElement;
  readonly initial: StudioLayoutPrefs;
  /** The user sized something: remember it. */
  save(layout: StudioLayoutPrefs): void;
}

export class StudioLayout {
  /** The borders: the studio puts them in the screen. */
  readonly borders: readonly HTMLElement[];
  private readonly config: StudioLayoutConfig;
  private layout: StudioLayoutPrefs;
  private readonly nodes: Readonly<Record<Border, HTMLElement>>;
  private readonly lifetime = new AbortController();
  private readonly resizeObserver: ResizeObserver;
  /** What the pointer was last over inside the screen. */
  private under: Element | null = null;

  constructor(config: StudioLayoutConfig) {
    this.config = config;
    this.layout = config.initial;
    const make = (border: Border, vertical: boolean, label: string): HTMLElement =>
      el('div', {
        class: `studio-border studio-border--${vertical ? 'v' : 'h'}`,
        attrs: {
          'data-border': border,
          role: 'separator',
          'aria-orientation': vertical ? 'vertical' : 'horizontal',
          'aria-label': `${label} (double-click: default size)`,
          tabindex: '0',
        },
      });
    this.nodes = {
      library: make('library', true, 'Resize the library'),
      inspector: make('inspector', true, 'Resize the inspector'),
      timeline: make('timeline', false, 'Resize the timeline'),
    };
    this.borders = Object.values(this.nodes);
    const { signal } = this.lifetime;
    for (const border of ['library', 'inspector', 'timeline'] as const) {
      this.listen(border);
    }
    config.screen.addEventListener(
      'pointermove',
      (event) => {
        this.under = event.target instanceof Element ? event.target : null;
      },
      { signal },
    );
    this.resizeObserver = new ResizeObserver(() => this.apply());
    this.resizeObserver.observe(config.screen);
  }

  /** The layout as the user sized it. */
  get current(): StudioLayoutPrefs {
    return this.layout;
  }

  /** Whether the timeline's tracks are compact. */
  get compact(): boolean {
    return this.layout.compact;
  }

  setCompact(compact: boolean): void {
    this.set({ ...this.layout, compact });
  }

  private set(next: StudioLayoutPrefs): void {
    this.layout = next;
    this.apply();
    this.config.save(next);
  }

  /** The screen's size, pixels. */
  private size(): { width: number; height: number } {
    const rect = this.config.screen.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  }

  /** Limits for `border` given the window. */
  private limits(border: Border): { min: number; max: number } {
    const { width, height } = this.size();
    if (border === 'timeline') {
      return {
        min: PANEL_MIN.timeline,
        max: Math.max(PANEL_MIN.timeline, height - PANEL_MIN.monitor - MONITOR_CHROME.height),
      };
    }
    // The other side panel and the monitor's width are kept.
    const other = this.layout[border === 'library' ? 'inspector' : 'library'];
    const otherWidth = other === null ? PANEL_MIN.side + 50 : other * width;
    return {
      min: PANEL_MIN.side,
      max: Math.max(
        PANEL_MIN.side,
        Math.min(width * SIDE_MAX_SHARE, width - otherWidth - MONITOR_CHROME.width),
      ),
    };
  }

  /** Puts the sizes on the screen as variables (the defaults where the user chose none). */
  apply(): void {
    const { screen } = this.config;
    const { width, height } = this.size();
    const set = (name: string, border: Border, share: number | null, whole: number): void => {
      if (share === null) {
        screen.style.removeProperty(name);
        return;
      }
      const { min, max } = this.limits(border);
      screen.style.setProperty(
        name,
        `${Math.round(Math.min(max, Math.max(min, share * whole)))}px`,
      );
    };
    set('--studio-lib-w', 'library', this.layout.library, width);
    set('--studio-insp-w', 'inspector', this.layout.inspector, width);
    set('--studio-tl-h', 'timeline', this.layout.timeline, height);
    screen.toggleAttribute('data-compact', this.layout.compact);
    this.place();
  }

  /** Puts the borders over the edges of the panels where they are now. */
  place(): void {
    const { screen } = this.config;
    if (!screen.hasAttribute('data-studio') || screen.hasAttribute('data-maximized')) {
      for (const node of this.borders) node.hidden = true;
      return;
    }
    const home = screen.getBoundingClientRect();
    const rect = (selector: string): DOMRect | null =>
      screen.querySelector(selector)?.getBoundingClientRect() ?? null;
    const library = rect('.studio-lib');
    const inspector = rect('.studio-insp');
    const timeline = rect('.studio-tl');
    const put = (
      node: HTMLElement,
      box: Partial<Record<'left' | 'top' | 'width' | 'height', number>>,
    ) => {
      node.hidden = false;
      for (const [name, value] of Object.entries(box)) node.style.setProperty(name, `${value}px`);
    };
    if (library !== null && inspector !== null && timeline !== null) {
      const top = library.top - home.top;
      const height = timeline.top - library.top;
      put(this.nodes.library, { left: library.right - home.left - 3, top, height, width: 6 });
      put(this.nodes.inspector, { left: inspector.left - home.left - 3, top, height, width: 6 });
      put(this.nodes.timeline, {
        left: 0,
        top: timeline.top - home.top - 3,
        width: home.width,
        height: 6,
      });
    }
  }

  private listen(border: Border): void {
    const node = this.nodes[border];
    const { signal } = this.lifetime;
    node.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        node.setPointerCapture(event.pointerId);
        node.dataset.dragging = 'true';
      },
      { signal },
    );
    node.addEventListener(
      'pointermove',
      (event) => {
        if (node.dataset.dragging !== 'true') return;
        const home = this.config.screen.getBoundingClientRect();
        let size: number;
        if (border === 'timeline') size = home.bottom - event.clientY;
        else if (border === 'library') size = event.clientX - home.left;
        else size = home.right - event.clientX;
        this.resizeTo(border, size, false);
      },
      { signal },
    );
    const end = (): void => {
      if (node.dataset.dragging !== 'true') return;
      delete node.dataset.dragging;
      this.config.save(this.layout);
    };
    node.addEventListener('pointerup', end, { signal });
    node.addEventListener('pointercancel', end, { signal });
    node.addEventListener('dblclick', () => this.set({ ...this.layout, [border]: null }), {
      signal,
    });
    // The arrows move a border that has the focus (Shift: further).
    node.addEventListener(
      'keydown',
      (event) => {
        const step =
          (event.shiftKey ? 64 : 16) *
          (event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1);
        if (!event.key.startsWith('Arrow')) return;
        event.preventDefault();
        event.stopPropagation();
        const grow = border === 'inspector' || border === 'timeline' ? -step : step;
        const now = this.sizeOf(border);
        this.resizeTo(border, now + grow, true);
      },
      { signal },
    );
  }

  /** The border's panel size now, pixels. */
  private sizeOf(border: Border): number {
    const selector = { library: '.studio-lib', inspector: '.studio-insp', timeline: '.studio-tl' }[
      border
    ];
    const box = this.config.screen.querySelector(selector)?.getBoundingClientRect();
    if (box === undefined) return 0;
    return border === 'timeline' ? box.height : box.width;
  }

  /** Sets the size of `border`'s panel to `size` pixels, within its limits; `save` keeps it. */
  private resizeTo(border: Border, size: number, save: boolean): void {
    const { width, height } = this.size();
    const { min, max } = this.limits(border);
    const share = Math.min(max, Math.max(min, size)) / (border === 'timeline' ? height : width);
    this.layout = { ...this.layout, [border]: share };
    this.apply();
    if (save) this.config.save(this.layout);
  }

  /**
   * Gives the whole screen to the panel under the pointer, or back to the layout when one has it.
   * The monitor is the picture with its title and controls.
   */
  toggleMaximize(): void {
    const { screen } = this.config;
    if (screen.hasAttribute('data-maximized')) {
      screen.removeAttribute('data-maximized');
    } else {
      const panel = this.panelUnder();
      if (panel === null) return;
      screen.dataset.maximized = panel;
    }
    this.place();
  }

  /** The panel the pointer was last over; null when it was over none of them. */
  private panelUnder(): MaximizedPanel | null {
    const under = this.under;
    if (under === null) return null;
    if (under.closest('.studio-lib')) return 'library';
    if (under.closest('.studio-insp')) return 'inspector';
    if (under.closest('.studio-tl')) return 'timeline';
    if (under.closest('.playback-view, .playback-bottom, .studio-monhead')) return 'monitor';
    return null;
  }

  /** Which panel has the screen; null when none. */
  get maximized(): MaximizedPanel | null {
    return (this.config.screen.dataset.maximized as MaximizedPanel | undefined) ?? null;
  }

  /** Gives the screen back to the layout (the studio closes). */
  restore(): void {
    this.config.screen.removeAttribute('data-maximized');
    this.place();
  }

  dispose(): void {
    this.lifetime.abort();
    this.resizeObserver.disconnect();
    for (const node of this.borders) node.remove();
    const { screen } = this.config;
    for (const name of ['--studio-lib-w', '--studio-insp-w', '--studio-tl-h']) {
      screen.style.removeProperty(name);
    }
    screen.removeAttribute('data-compact');
    screen.removeAttribute('data-maximized');
  }
}
