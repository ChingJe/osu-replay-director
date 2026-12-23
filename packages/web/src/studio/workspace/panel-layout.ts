/**
 * How the studio's panels are sized: the borders between the library, the monitor, the inspector
 * and the timeline are dragged (the pointer shows it, the border lights up), with a smallest size
 * for each panel, and a double-click puts a border back to its default. The sizes are kept as
 * shares of the window (`StudioLayoutPrefs`) and follow it when it is resized. One panel can take
 * the whole screen (the one under the pointer) and give it back. The grid itself is CSS
 * (`studio.css`) reading the sizes from variables on the screen.
 */

import type { CoveredSides } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { COVERED_BY_ANY, coveredSidesOf } from '../../geometry/platform-areas.ts';
import { holdPress } from '../../ui/held-press.ts';
import type { MarkerKind, StudioLayoutPrefs } from '../../prefs/studio-layout-prefs.ts';
import type { PlatformAreas } from '../../geometry/platform-areas.ts';
import { shareOfSize, sizeOfShare } from './panel-layout-limits.ts';
import type { Border } from './panel-layout-limits.ts';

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

  /** Whether the timeline panel shows its Mixer tab. */
  get mixer(): boolean {
    return this.layout.mixer;
  }

  setMixer(mixer: boolean): void {
    this.set({ ...this.layout, mixer });
  }

  /** Whether the library panel's section `id` is open (all are until the user folds one). */
  binOpen(id: string): boolean {
    return !this.layout.closedBins.includes(id);
  }

  /** Opens or folds the library panel's section `id`, and remembers it for this computer. */
  setBinOpen(id: string, open: boolean): void {
    if (this.binOpen(id) === open) return;
    const closed = this.layout.closedBins.filter((entry) => entry !== id);
    this.set({ ...this.layout, closedBins: open ? closed : [...closed, id] });
  }

  /** Whether the style picker's part `key` is open: the user's choice, else `fallback`. */
  styleFoldOpen(key: string, fallback: boolean): boolean {
    return this.layout.styleFolds[key] ?? fallback;
  }

  /** Opens or folds the style picker's part `key`, and remembers it for this computer. */
  setStyleFoldOpen(key: string, open: boolean): void {
    if (this.layout.styleFolds[key] === open) return;
    this.set({ ...this.layout, styleFolds: { ...this.layout.styleFolds, [key]: open } });
  }

  /** The kinds of marker the timeline's marker lane shows. */
  get markerKinds(): readonly MarkerKind[] {
    return this.layout.markerKinds;
  }

  /** Remembers which kinds of marker the lane shows, for this computer. */
  setMarkerKinds(markerKinds: readonly MarkerKind[]): void {
    this.set({ ...this.layout, markerKinds });
  }

  get platformAreas(): PlatformAreas {
    return this.layout.platformAreas;
  }

  /** What the platform areas chosen cover; null while they are off. */
  get coveredSides(): CoveredSides | null {
    return coveredSidesOf(this.layout.platformAreas, this.layout.customAreas);
  }

  /** The first time `custom` is chosen, its numbers are those of what was chosen before. */
  setPlatformAreas(platformAreas: PlatformAreas): void {
    const customAreas =
      platformAreas === 'custom'
        ? (this.layout.customAreas ?? this.coveredSides ?? COVERED_BY_ANY)
        : this.layout.customAreas;
    this.set({ ...this.layout, platformAreas, customAreas });
  }

  get customAreas(): CoveredSides | null {
    return this.layout.customAreas;
  }

  setCustomAreas(customAreas: CoveredSides): void {
    this.set({ ...this.layout, customAreas });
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

  /** Puts the sizes on the screen as variables (the defaults where the user chose none). */
  apply(): void {
    const { screen } = this.config;
    const screenSize = this.size();
    const set = (name: string, border: Border, share: number | null): void => {
      if (share === null) screen.style.removeProperty(name);
      else {
        const size = sizeOfShare(border, share, screenSize, this.layout);
        screen.style.setProperty(name, `${size}px`);
      }
    };
    set('--studio-lib-w', 'library', this.layout.library);
    set('--studio-insp-w', 'inspector', this.layout.inspector);
    set('--studio-tl-h', 'timeline', this.layout.timeline);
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
    let release = (): void => {};
    node.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        node.setPointerCapture(event.pointerId);
        node.dataset.dragging = 'true';
        const was = this.layout[border];
        const takeBack = (): void => {
          delete node.dataset.dragging;
          release();
          this.layout = { ...this.layout, [border]: was };
          this.apply();
        };
        release();
        release = holdPress({ drop: takeBack, takeBack });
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
      release();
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
    const share = shareOfSize(border, size, this.size(), this.layout);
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
