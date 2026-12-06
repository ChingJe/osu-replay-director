/**
 * Just enough of a document for the tests that build the inspector's rows: elements with
 * attributes, `data-*`, classes, children, listeners, the `disabled` and `hidden` flags, and
 * `querySelector(All)` for tags, classes, `[attr]`, `[attr="value"]`, descendants and lists. It is
 * installed as the global `document` with `installFakeDom()`; it checks nothing about what the
 * markup means, only what the code under test reads and writes.
 */
import { vi } from 'vitest';

type Listener = (event: { type: string; target: FakeElement; stopPropagation(): void }) => void;

const camel = (name: string): string =>
  name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Whether `element` matches one compound selector (`button`, `.x`, `[data-a="b"]`, joined). */
function matchesCompound(element: FakeElement, compound: string): boolean {
  const parts = compound.match(/(\.[\w-]+|\[[^\]]+\]|^[\w-]+|\*)/g) ?? [];
  return parts.every((part) => {
    if (part === '*') return true;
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
  };
  text = '';
  hidden = false;
  tabIndex = 0;
  inert = false;
  disabled = false;
  innerHTML = '';

  readonly tagName: string;

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
    // `dataset.fooBar` is the attribute `data-foo-bar`.
    this.dataset = new Proxy({} as Record<string, string>, {
      get: (_, key: string) => this.attributes.get(`data-${kebab(key)}`),
      set: (_, key: string, value: string) => {
        this.attributes.set(`data-${kebab(key)}`, String(value));
        return true;
      },
      has: (_, key: string) => this.attributes.has(`data-${kebab(key)}`),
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
      node.parent = this;
      this.children.push(node);
    }
  }
  prepend(...nodes: FakeElement[]): void {
    for (const node of nodes) node.parent = this;
    this.children.unshift(...nodes);
  }
  replaceChildren(...nodes: (FakeElement | string)[]): void {
    for (const child of this.children) child.parent = null;
    this.children.length = 0;
    this.text = '';
    this.append(...nodes);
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
  /** Runs the listeners of `type` on this element, then up its parents; a disabled button does nothing for a click. */
  dispatch(type: string): void {
    if (type === 'click' && this.disabled) return;
    let stopped = false;
    const event = {
      type,
      target: this,
      stopPropagation: () => {
        stopped = true;
      },
    };
    for (let node: FakeElement | null = this; node !== null && !stopped; node = node.parent) {
      for (const listener of node.listeners.get(type) ?? []) listener(event);
    }
  }
  click(): void {
    this.dispatch('click');
  }
  focus(): void {}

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

/** Installs the fake as the global `document`; undone by `vi.unstubAllGlobals()`. */
export function installFakeDom(): void {
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_: string, tag: string) => new FakeElement(tag),
  });
}

/** `root` and everything under it that matches `selector`, in document order. */
export function allOf(root: FakeElement, selector: string): FakeElement[] {
  return [...(matches(root, selector) ? [root] : []), ...root.querySelectorAll(selector)];
}
