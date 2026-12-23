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

  /** Whether its focus would be drawn: it came from the keyboard. */
  focusVisible = false;

  /** Only the selectors the module uses: tags, `[name]`, `[name=value]`, `:not(...)` of those and of `:focus-visible`. */
  matches(selector: string): boolean {
    return selector.split(',').some((part) => {
      const [, tag = '', rest = ''] = /^\s*([a-z]*)(.*?)\s*$/.exec(part)!;
      if (tag !== '' && tag.toUpperCase() !== this.tagName) return false;
      if (rest.includes(':not(:focus-visible)') && this.focusVisible) return false;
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

  /** The options of the last `focus()` call. */
  focusOptions: FocusOptions | undefined;

  focus(options?: FocusOptions): void {
    this.focusOptions = options;
    page.focused = this;
  }
}

const page = {
  body: new FakeElement('body'),
  focused: null as FakeElement | null,
  get activeElement(): FakeElement {
    return this.focused?.isConnected === true ? this.focused : this.body;
  },
  /** The text selected in the field that has the focus. */
  chosen: '',
  getSelection: () => page.chosen,
};

const button = (attributes: Record<string, string> = {}) =>
  new FakeElement('button', { type: 'button', ...attributes });

/** A track's header with its mute and solo buttons, named by focus keys. */
const header = (track: string) =>
  new FakeElement('div', { 'data-track': track, 'data-focus-key': track }, [
    button({ 'data-act': 'mute', 'data-track': track, 'data-focus-key': 'mute' }),
    button({ 'data-act': 'solo', 'data-track': track, 'data-focus-key': 'solo' }),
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
  page.chosen = '';
  vi.stubGlobal('document', page);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('keeping the focus on a control as its panel is drawn again', () => {
  it('stays on a control that is taken out and put back as it was', () => {
    const kept = header('a');
    root.replaceChildren(kept);
    kept.querySelectorAll('button')[0]!.focus();
    keepingFocus(root as unknown as HTMLElement, () => {
      root.replaceChildren(header('new'), kept);
      // The browser takes the focus from an element that leaves the page, though it comes back.
      page.focused = null;
    });
    expect(page.activeElement).toBe(kept.querySelectorAll('button')[0]);
  });

  it('goes to the control named as before even when a control was added before it', () => {
    root.replaceChildren(header('a'), header('b'));
    root.querySelectorAll('button')[3]!.focus();
    redraw(header('new'), header('a'), header('b'));
    // The same place would be the solo of track a.
    expect(page.activeElement.getAttribute('data-act')).toBe('solo');
    expect(page.activeElement.getAttribute('data-track')).toBe('b');
  });

  it('goes to the same one of controls named alike', () => {
    const row = () =>
      new FakeElement('div', { 'data-prop': 'x', 'data-focus-key': 'x' }, [button(), button()]);
    root.replaceChildren(row());
    root.querySelectorAll('button')[1]!.focus();
    redraw(row());
    expect(focusedAmong('button')).toBe(1);
    // One more of them: which one it was is no longer known.
    root.querySelectorAll('button')[1]!.focus();
    redraw(
      new FakeElement('div', { 'data-prop': 'x', 'data-focus-key': 'x' }, [
        button(),
        button(),
        button(),
      ]),
    );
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
    const box = () =>
      new FakeElement('input', {
        type: 'checkbox',
        'data-thumb-from-source': 'x',
        'data-focus-key': 'from-source:x',
      });
    root.replaceChildren(
      new FakeElement('input', { type: 'text', 'data-thumb-manual': 'x' }),
      box(),
    );
    root.querySelectorAll('input')[1]!.focus();
    redraw(new FakeElement('input', { type: 'text', 'data-thumb-manual': 'x' }), box());
    expect(focusedAmong('input')).toBe(1);
  });

  const sliderRow = () =>
    new FakeElement('div', { 'data-prop': 'x', 'data-focus-key': 'x' }, [
      new FakeElement('input', { type: 'range' }),
    ]);

  it('keeps it on a slider reached by the keyboard, which the arrow keys move', () => {
    root.replaceChildren(sliderRow());
    const slider = root.querySelectorAll('input')[0]!;
    slider.focusVisible = true;
    slider.focus();
    redraw(sliderRow());
    expect(focusedAmong('input')).toBe(0);
  });

  it('leaves it on the page after a slider was dragged by the mouse', () => {
    root.replaceChildren(sliderRow());
    root.querySelectorAll('input')[0]!.focus();
    redraw(sliderRow());
    expect(page.activeElement).toBe(page.body);
  });

  it('leaves a field being typed in, a focus outside the panel and one the drawing moved', () => {
    root.replaceChildren(new FakeElement('input', { type: 'text', 'data-field': 'x' }));
    root.querySelectorAll('input')[0]!.focus();
    redraw(new FakeElement('input', { type: 'text', 'data-field': 'x' }));
    expect(page.activeElement).toBe(page.body);

    const solo = () => button({ 'data-act': 'solo', 'data-focus-key': 'solo' });
    const mute = () => button({ 'data-act': 'mute', 'data-focus-key': 'mute' });
    const outside = solo();
    page.body.replaceChildren(root, outside);
    root.replaceChildren(solo());
    outside.focus();
    redraw(solo());
    expect(page.activeElement).toBe(outside);

    root.replaceChildren(solo(), mute());
    root.querySelectorAll('button')[0]!.focus();
    keepingFocus(root as unknown as HTMLElement, () => {
      root.replaceChildren(solo(), mute());
      root.querySelectorAll('button')[1]!.focus();
    });
    expect(page.activeElement.getAttribute('data-act')).toBe('mute');
  });

  it('gives a field typed in to the field drawn in its place when asked to', () => {
    const field = () => new FakeElement('input', { type: 'text', 'data-focus-key': 'x' });
    root.replaceChildren(button({ 'data-focus-key': 'y' }), field());
    root.querySelectorAll('input')[0]!.focus();
    keepingFocus(
      root as unknown as HTMLElement,
      () => root.replaceChildren(button({ 'data-focus-key': 'new' }), button(), field()),
      { fields: true },
    );
    expect(page.activeElement).toBe(root.querySelectorAll('input')[0]);
  });

  it.each([
    ['selects the text of the field drawn again when all of it was selected', '7', 1],
    ['leaves the text of the field drawn again when none of it was selected', '', 0],
  ])('%s', (_name, chosen, times) => {
    const select = vi.fn();
    const field = () =>
      Object.assign(new FakeElement('input', { type: 'number', 'data-focus-key': 'x' }), {
        value: '7',
        select,
      });
    root.replaceChildren(field());
    root.querySelectorAll('input')[0]!.focus();
    page.chosen = chosen;
    keepingFocus(root as unknown as HTMLElement, () => root.replaceChildren(field()), {
      fields: true,
    });
    expect(select).toHaveBeenCalledTimes(times);
  });

  it('gives the focus to the first control of its row when asked to and the control is gone', () => {
    const help = () => button({ 'data-focus-key': 'help', tabindex: '-1' });
    const row = (id: string, ...controls: FakeElement[]) =>
      new FakeElement('div', { 'data-focus-key': id }, [
        new FakeElement('div', { 'data-focus-key': 'choice' }, controls),
      ]);
    const connect = () => button({ 'data-focus-key': 'connect' });
    const cancel = () => button({ 'data-focus-key': 'cancel' });
    const draw = (fallback: 'none' | 'row', ...children: FakeElement[]) =>
      keepingFocus(root as unknown as HTMLElement, () => root.replaceChildren(...children), {
        fallback,
      });

    // The row's Connect button becomes Cancel: the row's first control that takes Tab has it.
    root.replaceChildren(row('api', help(), connect()), row('other', connect()));
    root.querySelectorAll('button')[1]!.focus();
    draw('row', row('api', help(), cancel()), row('other', connect()));
    expect(page.activeElement.getAttribute('data-focus-key')).toBe('cancel');
    expect(page.activeElement.parentElement?.parentElement?.getAttribute('data-focus-key')).toBe(
      'api',
    );

    // By default the helper does not guess.
    root.querySelectorAll('button')[1]!.focus();
    draw('none', row('api', help(), connect()), row('other', connect()));
    expect(page.activeElement).toBe(page.body);

    // A row that is gone, or one with nothing to take the focus, leaves it on the page.
    root.replaceChildren(row('api', connect()));
    root.querySelectorAll('button')[0]!.focus();
    draw('row', row('other', connect()));
    expect(page.activeElement).toBe(page.body);
    root.replaceChildren(row('api', connect()));
    root.querySelectorAll('button')[0]!.focus();
    draw('row', row('api', help()));
    expect(page.activeElement).toBe(page.body);
  });

  it('names a control by its focus keys only, not by its other attributes', () => {
    // The track named only by `data-track`: a header added before it moves its place.
    const plain = (track: string) =>
      new FakeElement('div', { 'data-track': track }, [
        button({ 'data-act': 'mute' }),
        button({ 'data-act': 'solo' }),
      ]);
    root.replaceChildren(plain('a'), plain('b'));
    root.querySelectorAll('button')[3]!.focus();
    redraw(plain('new'), plain('a'), plain('b'));
    expect(page.activeElement).toBe(page.body);
  });

  it('gives the focus without scrolling the control into view', () => {
    root.replaceChildren(header('a'));
    root.querySelectorAll('button')[0]!.focus();
    redraw(header('a'));
    expect(page.activeElement.focusOptions).toEqual({ preventScroll: true });
  });

  it('tells rows of the same key in different sections apart by their order', () => {
    const row = () => button({ 'data-focus-key': 'row' });
    const sections = (...rows: FakeElement[][]) =>
      rows.map((list) => new FakeElement('div', {}, list));
    root.replaceChildren(...sections([row()], [row()]));
    root.querySelectorAll('button')[1]!.focus();
    redraw(...sections([row()], [row()]));
    expect(focusedAmong('button')).toBe(1);
  });

  it('does not guess a row when two rows of its key are drawn', () => {
    const row = (...controls: FakeElement[]) =>
      new FakeElement('div', { 'data-focus-key': 'row' }, controls);
    root.replaceChildren(row(button({ 'data-focus-key': 'a' })));
    root.querySelectorAll('button')[0]!.focus();
    keepingFocus(
      root as unknown as HTMLElement,
      () => root.replaceChildren(row(button()), row(button())),
      { fallback: 'row' },
    );
    expect(page.activeElement).toBe(page.body);
  });
});
