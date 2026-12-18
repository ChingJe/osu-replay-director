import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepingFocus } from '../src/ui/keep-focus.ts';

/** As much of an element as the focus keeper reads: its tag, attributes, place and focus. */
class FakeElement {
  parentElement: FakeElement | null = null;
  children: FakeElement[] = [];
  readonly tagName: string;
  readonly #attributes: Record<string, string>;

  constructor(tag: string, attributes: Record<string, string> = {}, children: FakeElement[] = []) {
    this.tagName = tag.toUpperCase();
    this.#attributes = attributes;
    this.replaceChildren(...children);
  }

  replaceChildren(...children: FakeElement[]): void {
    for (const child of this.children) child.parentElement = null;
    this.children = children;
    for (const child of children) child.parentElement = this;
  }

  getAttribute(name: string): string | null {
    return this.#attributes[name] ?? null;
  }

  getAttributeNames(): string[] {
    return Object.keys(this.#attributes);
  }

  get isConnected(): boolean {
    return page.body.contains(this);
  }

  contains(other: FakeElement | null): boolean {
    for (let node = other; node !== null; node = node.parentElement) if (node === this) return true;
    return false;
  }

  /** Only the selectors the module uses: tags, `[name]`, `[name=value]` and `:not(...)` of those. */
  matches(selector: string): boolean {
    return selector.split(',').some((part) => {
      const [, tag = '', rest = ''] = /^\s*([a-z]*)(.*?)\s*$/.exec(part)!;
      if (tag !== '' && tag.toUpperCase() !== this.tagName) return false;
      return [...rest.matchAll(/(:not\()?\[([a-z-]+)(?:=([a-z-]+))?\]\)?/g)].every(
        ([, not, name, value]) => {
          const actual = this.getAttribute(name!);
          const hit = actual !== null && (value === undefined || actual === value);
          return not === undefined ? hit : !hit;
        },
      );
    });
  }

  querySelectorAll(selector: string): FakeElement[] {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }

  focus(): void {
    page.focused = this;
  }
}

const page = {
  body: new FakeElement('body'),
  focused: null as FakeElement | null,
  get activeElement(): FakeElement {
    return this.focused?.isConnected === true ? this.focused : this.body;
  },
};

const button = (attributes: Record<string, string> = {}) =>
  new FakeElement('button', { type: 'button', ...attributes });

/** A track's header with its mute and solo buttons. */
const header = (track: string) =>
  new FakeElement('div', { 'data-track': track }, [
    button({ 'data-act': 'mute', 'data-track': track }),
    button({ 'data-act': 'solo', 'data-track': track }),
  ]);

let root: FakeElement;

/** Draws `root` again with `children` through the focus keeper. */
function redraw(...children: FakeElement[]): void {
  keepingFocus(root as unknown as HTMLElement, () => root.replaceChildren(...children));
}

/** The element of `root` that has the focus, by its place among the elements matching `selector`. */
const focusedAmong = (selector: string): number =>
  root.querySelectorAll(selector).indexOf(page.activeElement);

beforeEach(() => {
  root = new FakeElement('div');
  page.body.replaceChildren(root);
  page.focused = null;
  vi.stubGlobal('document', page);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('keeping the focus on a control as its panel is drawn again', () => {
  it('goes to the control named as before even when a control was added before it', () => {
    root.replaceChildren(header('a'), header('b'));
    root.querySelectorAll('button')[3]!.focus();
    redraw(header('new'), header('a'), header('b'));
    // The same place would be the solo of track a.
    expect(page.activeElement.getAttribute('data-act')).toBe('solo');
    expect(page.activeElement.getAttribute('data-track')).toBe('b');
  });

  it('goes to the same one of controls named alike', () => {
    const row = () => new FakeElement('div', { 'data-prop': 'x' }, [button(), button()]);
    root.replaceChildren(row());
    root.querySelectorAll('button')[1]!.focus();
    redraw(row());
    expect(focusedAmong('button')).toBe(1);
    // One more of them: which one it was is no longer known.
    root.querySelectorAll('button')[1]!.focus();
    redraw(new FakeElement('div', { 'data-prop': 'x' }, [button(), button(), button()]));
    expect(page.activeElement).toBe(page.body);
  });

  it('leaves the focus on the page when the named control is gone', () => {
    root.replaceChildren(header('a'), header('b'));
    root.querySelectorAll('button')[3]!.focus();
    redraw(header('a'), header('c'));
    expect(page.activeElement).toBe(page.body);
  });

  it('takes the same place for a control nothing names, only among as many of the same kind', () => {
    root.replaceChildren(button(), button(), button());
    root.querySelectorAll('button')[1]!.focus();
    redraw(button(), button(), button());
    expect(focusedAmong('button')).toBe(1);

    root.querySelectorAll('button')[1]!.focus();
    redraw(button(), button(), button(), button());
    expect(page.activeElement).toBe(page.body);

    root.replaceChildren(button(), new FakeElement('input', { type: 'checkbox' }));
    root.querySelectorAll('input')[0]!.focus();
    redraw(button(), new FakeElement('input', { type: 'radio' }));
    expect(page.activeElement).toBe(page.body);
  });

  it('keeps it on a box to tick, as on a button', () => {
    const box = () => new FakeElement('input', { type: 'checkbox', 'data-thumb-from-source': 'x' });
    root.replaceChildren(
      new FakeElement('input', { type: 'text', 'data-thumb-manual': 'x' }),
      box(),
    );
    root.querySelectorAll('input')[1]!.focus();
    redraw(new FakeElement('input', { type: 'text', 'data-thumb-manual': 'x' }), box());
    expect(focusedAmong('input')).toBe(1);
  });

  it('leaves a field being typed in, a focus outside the panel and one the drawing moved', () => {
    root.replaceChildren(new FakeElement('input', { type: 'text', 'data-field': 'x' }));
    root.querySelectorAll('input')[0]!.focus();
    redraw(new FakeElement('input', { type: 'text', 'data-field': 'x' }));
    expect(page.activeElement).toBe(page.body);

    const outside = button({ 'data-act': 'solo' });
    page.body.replaceChildren(root, outside);
    root.replaceChildren(button({ 'data-act': 'solo' }));
    outside.focus();
    redraw(button({ 'data-act': 'solo' }));
    expect(page.activeElement).toBe(outside);

    root.replaceChildren(button({ 'data-act': 'solo' }), button({ 'data-act': 'mute' }));
    root.querySelectorAll('button')[0]!.focus();
    keepingFocus(root as unknown as HTMLElement, () => {
      root.replaceChildren(button({ 'data-act': 'solo' }), button({ 'data-act': 'mute' }));
      root.querySelectorAll('button')[1]!.focus();
    });
    expect(page.activeElement.getAttribute('data-act')).toBe('mute');
  });
});
