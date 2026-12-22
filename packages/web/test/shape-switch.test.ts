/** The header's 16:9 | 9:16: what each side opens, asks and says. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '@ord/core';
import type { VerticalStart, VerticalVersion } from '../src/studio/versions/file-host.ts';
import { ShapeSwitch } from '../src/studio/versions/shape-switch.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { ID_A, ID_B, META } from './project-files-fake.ts';

const ID_C = 'cccccccccccc';
const settle = () => new Promise((resolve) => setImmediate(resolve));
const start = (name: string): VerticalStart => ({
  name,
  hint: `${name} hint`,
  prepare: async () => {},
  make: () => null,
});
const version = (id: string, shape?: 'vertical'): ProjectSummary => ({
  id,
  meta: { ...META, name: id },
  modifiedAt: 1,
  bytes: 1,
  damaged: false,
  ...(shape === undefined ? {} : { shape }),
});

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('getComputedStyle', () => ({}));
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800, addEventListener: () => {} });
});
afterEach(() => vi.unstubAllGlobals());

const CREATED: VerticalVersion = {
  name: 'Song (Vertical)',
  created: true,
  opened: true,
  notes: [],
};

function mounted(
  versions: ProjectSummary[],
  open = ID_A,
  created: VerticalVersion | null = CREATED,
) {
  const toasts: string[] = [];
  let listener = (): void => {};
  let listing: Promise<void> = Promise.resolve();
  const now = { id: open };
  const file = {
    id: () => now.id,
    name: () => 'Song',
    shape: () => versions.find(({ id }) => id === now.id)?.shape ?? ('horizontal' as const),
    versions: vi.fn(async () => {
      await listing;
      return versions;
    }),
    switchTo: vi.fn(async (id: string) => {
      now.id = id;
      listener();
      return true;
    }),
    createVertical: vi.fn(async (_: VerticalStart) => created),
    stay: vi.fn(),
    saveAs: async () => {},
    rename: async () => {},
    play: () => ({ title: 'Song', subtitle: 'Auto' }),
    onChange: (each: () => void) => {
      listener = each;
      return () => {};
    },
  };
  const shape = new ShapeSwitch({
    file,
    starts: [start('First'), start('Second')],
    toast: (message) => void toasts.push(message),
  });
  const element = shape.element as unknown as FakeElement;
  FakeElement.body.append(element);
  const side = (name: string) => element.querySelector(`[data-shape="${name}"]`)!;
  return {
    file,
    toasts,
    shape,
    horizontal: side('horizontal'),
    vertical: side('vertical'),
    hold: (until: Promise<void>) => {
      listing = until;
    },
    menu: () => allOf(FakeElement.body, '[data-item="vertical-start"]'),
  };
}
const pressed = (button: FakeElement) => button.getAttribute('aria-pressed');

describe('the switch between the shapes', () => {
  it('opens the version of the other shape edited last, and shows which is open', async () => {
    const { file, horizontal, vertical, toasts, menu } = mounted([
      version(ID_C, 'vertical'),
      version(ID_B, 'vertical'),
      version(ID_A),
    ]);
    expect([pressed(horizontal), pressed(vertical)]).toEqual(['true', 'false']);
    vertical.click();
    await settle();
    expect(file.switchTo).toHaveBeenCalledWith(ID_C);
    expect(menu()).toEqual([]);
    expect([pressed(horizontal), pressed(vertical)]).toEqual(['false', 'true']);
    expect(toasts).toEqual(['Opened ‘Song’']);
  });

  it('asks what to start from when there is no vertical version, the first choice ready', async () => {
    const { file, vertical, toasts, menu } = mounted([version(ID_A)]);
    vertical.click();
    await settle();
    expect(file.createVertical).not.toHaveBeenCalled();
    expect(FakeElement.body.querySelector('.menu__header')!.textContent).toBe(
      'New vertical version — start from',
    );
    expect(menu().map((item) => item.textContent)).toEqual([
      'FirstFirst hint',
      'SecondSecond hint',
    ]);
    expect(FakeElement.focused).toBe(menu()[0]);
    menu()[1]!.click();
    await settle();
    expect(file.createVertical.mock.calls.map(([{ name }]) => name)).toEqual(['Second']);
    expect(toasts).toEqual(['Created “Song (Vertical)”. The 16:9 version is unchanged.']);
  });

  it('goes on making the one asked for when the vertical side is pressed again', async () => {
    const { file, vertical, menu } = mounted([version(ID_A)]);
    let release!: () => void;
    const written = new Promise<void>((resolve) => (release = resolve));
    file.createVertical.mockImplementationOnce(() => written.then(() => CREATED));
    vertical.click();
    await settle();
    menu()[0]!.click();
    file.stay.mockClear();
    vertical.click();
    await settle();
    expect(file.stay).not.toHaveBeenCalled();
    expect(menu()).toEqual([]);
    release();
    await settle();
    vertical.click();
    await settle();
    expect(menu()).toHaveLength(2);
  });

  it('says what could not be made smaller', async () => {
    const notes = ['the skin “A” could not be read'];
    const { vertical, toasts, menu } = mounted([], ID_A, { ...CREATED, notes });
    vertical.click();
    await settle();
    menu()[0]!.click();
    await settle();
    expect(toasts[0]).toMatch(/unchanged\. The skin “A” could not be read\.$/);
  });

  it('gives up the vertical side when the horizontal one is pressed right after it', async () => {
    const { file, horizontal, vertical, hold, menu } = mounted([version(ID_A)]);
    let release!: () => void;
    hold(new Promise((resolve) => (release = resolve)));
    vertical.click();
    horizontal.click();
    release();
    await settle();
    expect(menu()).toEqual([]);
    expect(file.stay).toHaveBeenCalled();
    expect(file.switchTo).not.toHaveBeenCalled();
  });

  it('greys the horizontal side out when the play has no such version, and says why', async () => {
    const { file, horizontal, toasts } = mounted([version(ID_B, 'vertical')], ID_B);
    await settle();
    expect(horizontal.getAttribute('aria-disabled')).toBe('true');
    expect(horizontal.dataset.tip).toBe('No 16:9 version of this replay');
    horizontal.click();
    await settle();
    expect(file.switchTo).not.toHaveBeenCalled();
    expect(toasts).toEqual(['No 16:9 version of this replay']);
    const both = mounted([version(ID_B, 'vertical'), version(ID_A)], ID_B);
    await settle();
    expect(both.horizontal.getAttribute('aria-disabled')).toBe('false');
  });

  it('says why nothing was opened', async () => {
    const { file, vertical, toasts } = mounted([version(ID_A), version(ID_B, 'vertical')]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    file.switchTo.mockRejectedValueOnce(new Error('Not saved'));
    vertical.click();
    await settle();
    expect(toasts).toEqual(['Not saved']);
  });
});
