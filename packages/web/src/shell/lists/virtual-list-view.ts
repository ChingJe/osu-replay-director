/**
 * A virtually scrolled list: of thousands of items only those in view (and two rows around)
 * are in the DOM, each placed absolutely in a sizer as tall as the whole list. The layout comes
 * from the list's stylesheet (`list-layout.ts`), so the same list serves the three list styles;
 * it is measured again whenever the element's size or the appearance changes.
 */

import { el } from '../../dom.ts';
import { itemBox, listLayout, readListMetrics, revealScroll, visibleItems } from './list-layout.ts';
import type { ListLayout } from './list-layout.ts';

export interface VirtualListOptions<T> {
  /** The scroll container; its classes and attributes stay the caller's. */
  readonly element: HTMLElement;
  /** A stable identity, so that an item keeps its element while it stays in view. */
  key(item: T): string;
  /** Makes the element of an item. */
  create(item: T): HTMLElement;
  /** Brings an item's element up to date (selection, matches); also right after `create`. */
  update(element: HTMLElement, item: T, index: number): void;
  /** The items in view changed (for loading their thumbnails); after they are in the DOM. */
  onRendered?(): void;
  /** The user (or a reveal) scrolled. */
  onScroll?(scrollTop: number): void;
}

export class VirtualList<T> {
  readonly element: HTMLElement;
  private readonly sizer: HTMLElement;
  private readonly options: VirtualListOptions<T>;
  private items: readonly T[] = [];
  private layout: ListLayout | null = null;
  private readonly rendered = new Map<string, { element: HTMLElement; index: number }>();
  private frame = 0;
  private readonly observer: ResizeObserver;
  private readonly lifetime = new AbortController();

  constructor(options: VirtualListOptions<T>) {
    this.options = options;
    this.element = options.element;
    this.sizer = el('div', { class: 'vlist__sizer' });
    this.element.append(this.sizer);
    this.element.addEventListener(
      'scroll',
      () => {
        // Items may reach past the sides (shifted banners); revealing one must not scroll the
        // list sideways, which `overflow-x: hidden` still allows.
        if (this.element.scrollLeft !== 0) this.element.scrollLeft = 0;
        this.schedule(true);
      },
      { passive: true, signal: this.lifetime.signal },
    );
    this.observer = new ResizeObserver(() => this.relayout());
    this.observer.observe(this.element);
  }

  /** The items, as last given. */
  get all(): readonly T[] {
    return this.items;
  }

  get scrollTop(): number {
    return this.element.scrollTop;
  }

  set scrollTop(value: number) {
    this.ensureLayout();
    this.element.scrollTop = value;
    this.render();
  }

  /** Replaces the items; elements of items still in view are kept. */
  setItems(items: readonly T[]): void {
    this.items = items;
    this.ensureLayout();
    this.render(true);
  }

  /** Updates every rendered element (the selection or the filter changed). */
  refresh(): void {
    for (const [, entry] of this.rendered) {
      const item = this.items[entry.index];
      if (item !== undefined) this.options.update(entry.element, item, entry.index);
    }
  }

  /** Measures again (the window, the theme or the list style changed). */
  relayout(): void {
    this.layout = null;
    this.ensureLayout();
    this.render(true);
  }

  /** Scrolls item `index` into view; `centre` puts it about 40 % down the viewport. */
  reveal(index: number, mode: 'nearest' | 'centre' = 'nearest'): void {
    if (index < 0 || index >= this.items.length) return;
    const layout = this.ensureLayout();
    const height = this.element.clientHeight;
    const target = revealScroll(
      index,
      layout,
      this.element.scrollTop,
      height,
      this.items.length,
      mode,
    );
    if (target !== this.element.scrollTop) {
      this.element.scrollTop = target;
      this.render();
    }
  }

  /** The rendered elements with their items, in no particular order. */
  *entries(): Iterable<{ element: HTMLElement; item: T; index: number }> {
    for (const [, entry] of this.rendered) {
      const item = this.items[entry.index];
      if (item !== undefined) yield { element: entry.element, item, index: entry.index };
    }
  }

  /** The element of the item with `key`, while it is rendered. */
  elementOf(key: string): HTMLElement | null {
    return this.rendered.get(key)?.element ?? null;
  }

  dispose(): void {
    this.lifetime.abort();
    this.observer.disconnect();
    if (this.frame !== 0) cancelAnimationFrame(this.frame);
  }

  private ensureLayout(): ListLayout {
    if (this.layout === null) {
      const metrics = readListMetrics(getComputedStyle(this.element));
      this.layout = listLayout(metrics, this.element.clientWidth, this.element.clientHeight);
    }
    return this.layout;
  }

  private schedule(scrolled: boolean): void {
    if (scrolled) this.options.onScroll?.(this.element.scrollTop);
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  /** Puts the items in view into the DOM; `all` updates the elements that stay as well. */
  private render(all = false): void {
    const layout = this.ensureLayout();
    const height = this.element.clientHeight;
    const range = visibleItems(this.items.length, layout, this.element.scrollTop, height);
    this.sizer.style.height = `${range.totalHeight}px`;
    const keep = new Set<string>();
    for (let index = range.first; index < range.end; index++) {
      const item = this.items[index]!;
      const key = this.options.key(item);
      keep.add(key);
      let entry = this.rendered.get(key);
      const fresh = entry === undefined;
      if (entry === undefined) {
        entry = { element: this.options.create(item), index };
        this.rendered.set(key, entry);
        this.sizer.append(entry.element);
      }
      const moved = entry.index !== index;
      entry.index = index;
      const box = itemBox(index, layout);
      const style = entry.element.style;
      style.top = `${box.top}px`;
      style.left = `${box.left}px`;
      style.width = `${box.width}px`;
      style.height = `${box.height}px`;
      if (fresh || moved || all) this.options.update(entry.element, item, index);
    }
    for (const [key, entry] of this.rendered) {
      if (keep.has(key)) continue;
      entry.element.remove();
      this.rendered.delete(key);
    }
    this.options.onRendered?.();
  }
}
