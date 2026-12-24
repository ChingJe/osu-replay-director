/**
 * Just enough of a document for the tests that build the inspector's rows: elements with
 * attributes, `data-*`, classes, children, listeners, the `disabled` and `hidden` flags, and
 * `querySelector(All)` for tags, classes, `[attr]`, `[attr="value"]`, descendants and lists,
 * `matches` (with `:not(...)`) and `contains`, the element that has the focus, a `body` that
 * `isConnected` is told by, and a fixed box for an element's size and place. It is installed as the
 * global `document` with `installFakeDom()`; it checks nothing about what the markup means, only
 * what the code under test reads and writes.
 */
import { vi } from 'vitest';

type Listener = (event: { type: string; target: FakeElement; stopPropagation(): void }) => void;

const camel = (name: string): string =>
  name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Whether `element` matches one compound selector (`button`, `.x`, `#x`, `[data-a="b"]`, joined). */
function matchesCompound(element: FakeElement, compound: string): boolean {
  const excluded = [...compound.matchAll(/:not\(([^)]*)\)/g)].map((found) => found[1]!);
  if (excluded.some((inner) => matchesCompound(element, inner))) return false;
  const parts =
    compound.replace(/:not\([^)]*\)/g, '').match(/([.#][\w-]+|\[[^\]]+\]|^[\w-]+|\*)/g) ?? [];
  return parts.every((part) => {
    if (part === '*') return true;
    if (part.startsWith('#')) return element.getAttribute('id') === part.slice(1);
    if (part.startsWith('.')) return element.classList.contains(part.slice(1));
    if (part.startsWith('[')) {
      const [, name, value] = /^\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]$/.exec(part)!;
      const have = element.getAttribute(name!);
      return value === undefined ? have !== null : have === value;
    }
    return element.tagName === part.toUpperCase();
  });
}

/** Whether `element` matches `selector`: a list of descendant chains. */
function matches(element: FakeElement, selector: string): boolean {
  return selector.split(',').some((chain) => {
    const steps = chain.trim().split(/\s+/);
    let node: FakeElement | null = element;
    if (!matchesCompound(node, steps.at(-1)!)) return false;
    for (let at = steps.length - 2; at >= 0; at--) {
      node = node.parent;
      while (node !== null && !matchesCompound(node, steps[at]!)) node = node.parent;
      if (node === null) return false;
    }
    return true;
  });
}

export class FakeElement {
  readonly children: FakeElement[] = [];
  parent: FakeElement | null = null;
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, Listener[]>();
  readonly style: Record<string, string> = {};
  readonly dataset: Record<string, string>;
  readonly classList = {
    add: (...names: string[]): void => {
      const all = new Set([...this.classes(), ...names]);
      this.attributes.set('class', [...all].join(' '));
    },
    remove: (...names: string[]): void => {
      this.attributes.set(
        'class',
        this.classes()
          .filter((name) => !names.includes(name))
          .join(' '),
      );
    },
    contains: (name: string): boolean => this.classes().includes(name),
    toggle: (name: string, force?: boolean): boolean => {
      const on = force ?? !this.classes().includes(name);
      if (on) this.classList.add(name);
      else this.classList.remove(name);
      return on;
    },
  };
  text = '';
  hidden = false;
  tabIndex = 0;
  inert = false;
  disabled = false;
  innerHTML = '';

  readonly tagName: string;

  /** The element that has the focus; null for none (it goes when the children of the element it is in are replaced). */
  static focused: FakeElement | null = null;
  /** The document's `body`: an element is connected when it is under it. */
  static body = new FakeElement('body');
  /** What a list is scrolled to, and the box every element has. */
  scrollTop = 0;
  offsetTop = 0;
  /** How often it was scrolled into view. */
  revealed = 0;
  offsetWidth = 120;
  offsetHeight = 90;
  clientHeight = 90;

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
    // `dataset.fooBar` is the attribute `data-foo-bar`.
    this.dataset = new Proxy({} as Record<string, string>, {
      // A failed comparison that prints the element asks for symbols too.
      get: (_, key: string | symbol) =>
        typeof key === 'symbol' ? undefined : this.attributes.get(`data-${kebab(key)}`),
      set: (_, key: string, value: string) => {
        this.attributes.set(`data-${kebab(key)}`, String(value));
        return true;
      },
      has: (_, key: string) => this.attributes.has(`data-${kebab(key)}`),
      deleteProperty: (_, key: string) => {
        this.attributes.delete(`data-${kebab(key)}`);
        return true;
      },
      ownKeys: () =>
        [...this.attributes.keys()]
          .filter((name) => name.startsWith('data-'))
          .map((name) => camel(name.slice(5))),
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
    });
  }

  private classes(): string[] {
    return (this.attributes.get('class') ?? '').split(/\s+/).filter(Boolean);
  }

  set className(value: string) {
    this.attributes.set('class', value);
  }
  get className(): string {
    return this.attributes.get('class') ?? '';
  }
  set textContent(value: string) {
    this.text = value;
    this.children.length = 0;
  }
  get textContent(): string {
    return this.text + this.children.map((child) => child.textContent).join('');
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }
  getAttributeNames(): string[] {
    return [...this.attributes.keys()];
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  toggleAttribute(name: string, force: boolean): void {
    if (force) this.attributes.set(name, '');
    else this.attributes.delete(name);
  }

  append(...nodes: (FakeElement | string)[]): void {
    for (const node of nodes) {
      if (typeof node === 'string') {
        this.text += node;
        continue;
      }
      if (node.parent !== null) node.remove();
      node.parent = this;
      this.children.push(node);
    }
  }
  prepend(...nodes: FakeElement[]): void {
    for (const node of nodes) {
      if (node.parent !== null) node.remove();
      node.parent = this;
    }
    this.children.unshift(...nodes);
  }
  /** The children (the fake keeps the text of an element apart from them). */
  get childNodes(): readonly FakeElement[] {
    return this.children;
  }
  get firstChild(): FakeElement | null {
    return this.children[0] ?? null;
  }
  get childElementCount(): number {
    return this.children.length;
  }
  get lastElementChild(): FakeElement | null {
    return this.children.at(-1) ?? null;
  }
  get nextSibling(): FakeElement | null {
    const siblings = this.parent?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  /** Takes the element out of its parent; the focus goes when it is in it. */
  remove(): void {
    if (FakeElement.focused !== null && this.contains(FakeElement.focused))
      FakeElement.focused = null;
    this.parent?.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  insertBefore(node: FakeElement, before: FakeElement | null): void {
    node.remove();
    node.parent = this;
    this.children.splice(
      before === null ? this.children.length : this.children.indexOf(before),
      0,
      node,
    );
  }
  before(node: FakeElement): void {
    this.parent?.insertBefore(node, this);
  }
  replaceChildren(...nodes: (FakeElement | string)[]): void {
    if (FakeElement.focused !== null && this.contains(FakeElement.focused))
      FakeElement.focused = null;
    for (const child of this.children) child.parent = null;
    this.children.length = 0;
    this.text = '';
    this.append(...nodes);
  }
  /** Puts `node` where this element is in its parent; this one is left out. */
  replaceWith(node: FakeElement): void {
    const parent = this.parent;
    if (parent === null) return;
    if (FakeElement.focused !== null && this.contains(FakeElement.focused))
      FakeElement.focused = null;
    parent.children[parent.children.indexOf(this)] = node;
    node.parent = parent;
    this.parent = null;
  }
  cloneNode(): FakeElement {
    const copy = new FakeElement(this.tagName);
    for (const [name, value] of this.attributes) copy.attributes.set(name, value);
    return copy;
  }

  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  removeEventListener(): void {}
  /**
   * Runs the listeners of `type` on this element, then up its parents, with `more` on the event; a
   * disabled button does nothing for a click. Whether the event was cancelled.
   */
  dispatch(type: string, more: object = {}): boolean {
    if (type === 'click' && this.disabled) return false;
    let stopped = false;
    let cancelled = false;
    const event = {
      type,
      target: this,
      ...more,
      preventDefault: () => {
        cancelled = true;
      },
      stopPropagation: () => {
        stopped = true;
      },
    };
    // The path is settled first, as in a browser: a listener may take its element off the page.
    const path: FakeElement[] = [];
    for (let node: FakeElement | null = this; node !== null; node = node.parent) path.push(node);
    for (const node of path) {
      if (stopped) break;
      for (const listener of node.listeners.get(type) ?? []) listener(event);
    }
    return cancelled;
  }
  dispatchEvent(event: { type: string }): void {
    this.dispatch(event.type);
  }
  click(): void {
    this.dispatch('click');
  }
  /** Of a `<dialog>`: `close` is told of after the script that closed it, as in a browser. */
  get open(): boolean {
    return this.hasAttribute('open');
  }
  showModal(): void {
    this.setAttribute('open', '');
  }
  close(): void {
    this.removeAttribute('open');
    queueMicrotask(() => this.dispatch('close'));
  }
  scrollIntoView(): void {
    this.revealed++;
  }
  blur(): void {
    if (FakeElement.focused === this) FakeElement.focused = null;
  }
  focus(): void {
    FakeElement.focused = this;
  }
  get parentElement(): FakeElement | null {
    return this.parent;
  }
  /** Whether the element is under the document's `body`, through every parent up to it. */
  get isConnected(): boolean {
    let top: FakeElement = this;
    while (top.parent !== null) top = top.parent;
    return top === FakeElement.body;
  }
  matches(selector: string): boolean {
    return matches(this, selector);
  }
  /** This element or the nearest of its parents that matches `selector`; null when none does. */
  closest(selector: string): FakeElement | null {
    for (let node: FakeElement | null = this; node !== null; node = node.parent)
      if (matches(node, selector)) return node;
    return null;
  }

  /** Whether `node` is this element or inside it. */
  contains(node: unknown): boolean {
    for (let at = node as FakeElement | null; at != null; at = at.parent)
      if (at === this) return true;
    return false;
  }
  getBoundingClientRect(): {
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
    height: number;
  } {
    return { left: 10, right: 110, top: 10, bottom: 30, width: 100, height: 20 };
  }

  querySelectorAll(selector: string): FakeElement[] {
    return this.children.flatMap((child) => [
      ...(matches(child, selector) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

/** The listeners put on the document since `installFakeDom`, with the signal that ends each. */
export const documentListeners: {
  type: string;
  signal: AbortSignal | undefined;
  listener: (event: unknown) => void;
}[] = [];

/** Installs the fake as the global `document`, with a `window` when there is none; undone by `vi.unstubAllGlobals()`. */
export function installFakeDom(): void {
  FakeElement.focused = null;
  FakeElement.body = new FakeElement('body');
  documentListeners.length = 0;
  if (!('window' in globalThis)) vi.stubGlobal('window', { addEventListener: () => {} });
  vi.stubGlobal('document', {
    getSelection: () => null,
    addEventListener: (
      type: string,
      listener: (event: unknown) => void,
      options?: { signal?: AbortSignal },
    ) => {
      documentListeners.push({ type, signal: options?.signal, listener });
    },
    body: FakeElement.body,
    querySelector: (selector: string) => FakeElement.body.querySelector(selector),
    querySelectorAll: (selector: string) => FakeElement.body.querySelectorAll(selector),
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_: string, tag: string) => new FakeElement(tag),
    hasFocus: () => true,
    get activeElement() {
      return FakeElement.focused;
    },
  });
}

/** `root` and everything under it that matches `selector`, in document order. */
export function allOf(root: FakeElement, selector: string): FakeElement[] {
  return [...(matches(root, selector) ? [root] : []), ...root.querySelectorAll(selector)];
}

/** Tells the listeners on the document that are not ended of `type`; returns whether it was cancelled. */
export function fireOnDocument(type: string, more: object = {}): boolean {
  let cancelled = false;
  const event = {
    type,
    preventDefault: () => (cancelled = true),
    stopPropagation: () => {},
    ...more,
  };
  for (const { type: of, signal, listener } of [...documentListeners]) {
    if (of === type && signal?.aborted !== true) listener(event);
  }
  return cancelled;
}
