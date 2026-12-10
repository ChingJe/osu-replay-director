/**
 * A list the user has open in a Select stays open when the panel it is in is drawn again, on a
 * stand-in document: the redrawn Select with the same name, place and options opens its list as
 * the old one was (scrolled to the same place, on the same item), and a choice made then acts on
 * what the panel shows now. A list whose row is gone, or whose options changed, closes, and the
 * old Select lets go of the document either way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepingOpenMenu } from '../src/ui/dropdown.ts';
import { Select } from '../src/ui/select.ts';
import { FakeElement, allOf, documentListeners, installFakeDom } from './fake-dom.ts';

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, addEventListener: () => {} });
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '0', paddingBottom: '0' }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const SKINS = ['clean', 'flat', 'neon', 'plain'].map((value) => ({
  value,
  label: `Skin ${value}`,
}));

interface Made {
  readonly select: Select<string>;
  readonly picked: string[];
}

/** A panel with one Select per name in `names`, each in its own row: the panel `container` holds it. */
function panel(names: readonly string[], options = SKINS): { rows: FakeElement[]; made: Made[] } {
  const made = names.map((name): Made => {
    const picked: string[] = [];
    const select = new Select<string>({
      label: name,
      name,
      options,
      value: 'flat',
      onChange: (value) => picked.push(value),
    });
    return { select, picked };
  });
  const rows = made.map((entry) => {
    const row = document.createElement('div') as unknown as FakeElement;
    row.append(entry.select.element as unknown as FakeElement);
    return row;
  });
  return { rows, made };
}

/** Draws `container` again as the inspector does, keeping the list that is open. */
const keep = (container: FakeElement, redraw: () => void): void =>
  keepingOpenMenu(container as unknown as Element, redraw);

const select = (container: FakeElement, name: string, place = 0): FakeElement =>
  allOf(container, `[data-select="${name}"]`)[place]!;
const button = (element: FakeElement): FakeElement => allOf(element, '.select__btn')[0]!;
const list = (element: FakeElement): FakeElement => allOf(element, '[role="listbox"]')[0]!;
const isOpen = (element: FakeElement): boolean => list(element).classList.contains('is-open');
const item = (element: FakeElement, value: string): FakeElement =>
  allOf(element, '[role="option"]').find((entry) => entry.getAttribute('data-value') === value)!;

/** The body of the panel, drawn as `drawn` is, as the inspector draws it. */
function shown(container: FakeElement, drawn: FakeElement[]): FakeElement {
  container.replaceChildren(...drawn);
  return container;
}

describe('a Select whose panel is drawn again while its list is open', () => {
  it('stays open at the same scroll, on the same item, and chooses for the panel drawn last', () => {
    const container = new FakeElement('div');
    const first = panel(['anchor']);
    shown(container, first.rows);
    button(select(container, 'anchor')).click();
    expect(isOpen(select(container, 'anchor'))).toBe(true);
    // The user scrolled the list and moved to the third item.
    list(select(container, 'anchor')).scrollTop = 37;
    item(select(container, 'anchor'), 'neon').focus();

    const second = panel(['anchor']);
    keep(container, () => container.replaceChildren(...second.rows));

    const now = select(container, 'anchor');
    expect(now).toBe(second.made[0]!.select.element);
    expect(isOpen(now)).toBe(true);
    expect(button(now).getAttribute('aria-expanded')).toBe('true');
    expect(list(now).scrollTop).toBe(37);
    expect(FakeElement.focused).toBe(item(now, 'neon'));
    // A choice made now reaches the panel drawn last, not the one before it.
    item(now, 'plain').click();
    expect(second.made[0]!.picked).toEqual(['plain']);
    expect(first.made[0]!.picked).toEqual([]);
    expect(isOpen(now)).toBe(false);
  });

  it('stays open through every redraw of a run of them', () => {
    const container = new FakeElement('div');
    shown(container, panel(['anchor']).rows);
    button(select(container, 'anchor')).click();
    item(select(container, 'anchor'), 'flat').focus();
    for (let redraw = 0; redraw < 5; redraw++) {
      const next = panel(['anchor']);
      keep(container, () => container.replaceChildren(...next.rows));
      expect(isOpen(select(container, 'anchor')), `redraw ${redraw}`).toBe(true);
      expect(FakeElement.focused).toBe(item(select(container, 'anchor'), 'flat'));
    }
  });

  it('keeps the list of the one that was open among several, and no other', () => {
    const container = new FakeElement('div');
    shown(container, panel(['skin', 'cursor', 'skin']).rows);
    // The second of the two named `skin` is open.
    button(select(container, 'skin', 1)).click();
    const next = panel(['skin', 'cursor', 'skin']);
    keep(container, () => container.replaceChildren(...next.rows));
    expect(isOpen(select(container, 'skin', 0))).toBe(false);
    expect(isOpen(select(container, 'cursor'))).toBe(false);
    expect(isOpen(select(container, 'skin', 1))).toBe(true);
  });

  it('leaves a closed one closed, and opens none', () => {
    const container = new FakeElement('div');
    shown(container, panel(['anchor']).rows);
    const before = documentListeners.length;
    keep(container, () => container.replaceChildren(...panel(['anchor']).rows));
    expect(isOpen(select(container, 'anchor'))).toBe(false);
    expect(documentListeners).toHaveLength(before);
  });

  it('closes when its row is gone, and lets go of the document', () => {
    const container = new FakeElement('div');
    shown(container, panel(['anchor', 'cursor']).rows);
    button(select(container, 'anchor')).click();
    const opened = documentListeners.filter((entry) => entry.type === 'pointerdown');
    expect(opened).toHaveLength(1);
    keep(container, () => container.replaceChildren(...panel(['cursor']).rows));
    expect(allOf(container, '[data-select="anchor"]')).toHaveLength(0);
    expect(isOpen(select(container, 'cursor'))).toBe(false);
    expect(opened[0]!.signal!.aborted).toBe(true);
    expect(documentListeners.filter((entry) => entry.type === 'pointerdown')).toHaveLength(1);
  });

  it('closes when its options changed, and lets go of the document', () => {
    const container = new FakeElement('div');
    shown(container, panel(['anchor']).rows);
    button(select(container, 'anchor')).click();
    const opened = documentListeners.find((entry) => entry.type === 'pointerdown')!;
    for (const options of [
      SKINS.slice(0, 3),
      [...SKINS.slice(0, 3), { value: 'other', label: 'Plain' }],
    ]) {
      keep(container, () => container.replaceChildren(...panel(['anchor'], options).rows));
      expect(isOpen(select(container, 'anchor'))).toBe(false);
    }
    expect(opened.signal!.aborted).toBe(true);
  });

  it('stays open, showing the new labels, when only the labels changed', () => {
    const container = new FakeElement('div');
    shown(container, panel(['anchor']).rows);
    button(select(container, 'anchor')).click();
    item(select(container, 'anchor'), 'neon').focus();
    const relabelled = SKINS.map((entry) => ({ ...entry, label: `${entry.label} now` }));
    keep(container, () => container.replaceChildren(...panel(['anchor'], relabelled).rows));
    const now = select(container, 'anchor');
    expect(isOpen(now)).toBe(true);
    expect(FakeElement.focused).toBe(item(now, 'neon'));
    expect(item(now, 'neon').textContent).toContain('Skin neon now');
  });

  it('is not touched when the redraw leaves it where it is', () => {
    const container = new FakeElement('div');
    const drawn = panel(['anchor']);
    shown(container, drawn.rows);
    button(select(container, 'anchor')).click();
    const opened = documentListeners.find((entry) => entry.type === 'pointerdown')!;
    keep(container, () => undefined);
    expect(isOpen(select(container, 'anchor'))).toBe(true);
    expect(opened.signal!.aborted).toBe(false);
  });
});

describe('the options of a Select that are set again', () => {
  it('change nothing while they are the same, so an open list is left as it is', () => {
    const container = new FakeElement('div');
    const drawn = panel(['anchor']);
    shown(container, drawn.rows);
    button(select(container, 'anchor')).click();
    const before = allOf(container, '[role="option"]');
    drawn.made[0]!.select.setOptions(SKINS.map((option) => ({ ...option })));
    expect(allOf(container, '[role="option"]')).toEqual(before);
    expect(allOf(container, '[role="option"]').every((entry, at) => entry === before[at])).toBe(
      true,
    );
  });

  it('keep an open list scrolled and on its item when they are others', () => {
    const container = new FakeElement('div');
    const drawn = panel(['anchor']);
    shown(container, drawn.rows);
    button(select(container, 'anchor')).click();
    list(select(container, 'anchor')).scrollTop = 21;
    item(select(container, 'anchor'), 'neon').focus();
    drawn.made[0]!.select.setOptions([...SKINS, { value: 'zebra', label: 'Skin zebra' }]);
    expect(allOf(container, '[role="option"]')).toHaveLength(5);
    expect(list(select(container, 'anchor')).scrollTop).toBe(21);
    expect(FakeElement.focused).toBe(item(select(container, 'anchor'), 'neon'));
    expect(isOpen(select(container, 'anchor'))).toBe(true);
  });
});

describe('the focus of a list that is open when it is redrawn or gets other options', () => {
  const withFooter = (): Select<string> => {
    const picked = new Select<string>({
      label: 'Skin',
      name: 'skin',
      options: SKINS,
      value: 'flat',
      onChange: () => undefined,
    });
    picked.setFooter({
      label: 'Ignore',
      checked: false,
      name: 'ignore',
      onToggle: () => undefined,
    });
    return picked;
  };
  const footerOf = (element: FakeElement): FakeElement => allOf(element, '[data-footer]')[0]!;

  it('stays on the footer when other options arrive', () => {
    const made = withFooter();
    const element = made.element as unknown as FakeElement;
    button(element).click();
    footerOf(element).focus();
    made.setOptions([...SKINS, { value: 'zebra', label: 'Skin zebra' }]);
    expect(FakeElement.focused).toBe(footerOf(element));
  });

  it('stays on the footer through a redraw', () => {
    const container = new FakeElement('div');
    const first = withFooter();
    container.replaceChildren(first.element as unknown as FakeElement);
    button(container).click();
    footerOf(container).focus();
    const next = withFooter();
    keep(container, () => container.replaceChildren(next.element as unknown as FakeElement));
    expect(isOpen(container)).toBe(true);
    expect(FakeElement.focused).toBe(footerOf(container));
  });

  it('is on no item when it was on none', () => {
    const container = new FakeElement('div');
    shown(container, panel(['anchor']).rows);
    button(select(container, 'anchor')).click();
    // The window lost the focus, say: the list is open, the keys are not in it.
    FakeElement.focused = null;
    keep(container, () => container.replaceChildren(...panel(['anchor']).rows));
    expect(isOpen(select(container, 'anchor'))).toBe(true);
    expect(FakeElement.focused).toBeNull();
  });
});
