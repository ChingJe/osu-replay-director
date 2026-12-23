/** The header's 16:9 | 9:16: what each side opens, asks and says. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '@ord/core';
import type { Asked, VerticalStart, VerticalVersion } from '../src/studio/versions/file-host.ts';
import { ShapeSwitch } from '../src/studio/versions/shape-switch.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { ID_A, ID_B, META } from './project-files-fake.ts';

const ID_C = 'cccccccccccc';
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 3; turn++) await new Promise((resolve) => setImmediate(resolve));
};
const start = (name: string): VerticalStart => ({
  name,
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
  notice: () => string | null = () => null,
  reading: () => Promise<void> = async () => {},
) {
  const toasts: string[] = [];
  let listener = (): void => {};
  let listing: Promise<void> = Promise.resolve();
  const now = { id: open };
  let asked: object | null = null;
  const ask = (): Asked => {
    const mine = {};
    asked = mine;
    return () => asked === mine;
  };
  const file = {
    id: () => now.id,
    name: () => 'Song',
    shape: () => versions.find(({ id }) => id === now.id)?.shape ?? ('horizontal' as const),
    versions: vi.fn(async () => {
      await listing;
      return versions;
    }),
    ask,
    switchTo: vi.fn(async (id: string, goesOn: Asked = ask()) => {
      await Promise.resolve();
      if (!goesOn()) return false;
      now.id = id;
      listener();
      return true;
    }),
    createVertical: vi.fn(async (_: VerticalStart, _goesOn?: Asked) => created),
    startHorizontal: vi.fn(async (_goesOn?: Asked) => true),
    stay: vi.fn(() => {
      asked = null;
    }),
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
    starts: async () => {
      await reading();
      return { starts: [start('First'), start('Second')], notice: notice() };
    },
    toast: (message) => void toasts.push(message),
  });
  const element = shape.element as unknown as FakeElement;
  FakeElement.body.append(element);
  const side = (name: string) => element.querySelector(`[data-shape="${name}"]`)!;
  return {
    file,
    toasts,
    shape,
    now,
    busy: () => element.getAttribute('aria-busy') !== null,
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
    expect(file.switchTo).toHaveBeenCalledWith(ID_C, expect.any(Function));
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
    expect(menu().map((item) => item.textContent)).toEqual(['First', 'Second']);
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
    const goesOn = file.createVertical.mock.calls[0]![1]!;
    vertical.click();
    await settle();
    expect(goesOn()).toBe(true);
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

  it('says once why the layout preset chosen is not offered, until it was there again', async () => {
    let notice: string | null = 'It is not available';
    const { vertical, toasts, menu } = mounted([version(ID_A)], ID_A, CREATED, () => notice);
    const ask = async (): Promise<void> => {
      vertical.click();
      await settle();
      expect(
        menu()
          .slice(-2)
          .map((item) => item.textContent),
      ).toEqual(['First', 'Second']);
    };
    await ask();
    await ask();
    expect(toasts).toEqual(['It is not available']);
    notice = null;
    await ask();
    notice = 'It is not available';
    await ask();
    expect(toasts).toEqual(['It is not available', 'It is not available']);
  });

  it('gives up the vertical side when the horizontal one is pressed right after it', async () => {
    const { file, horizontal, vertical, hold, menu, busy } = mounted([version(ID_A)]);
    let release!: () => void;
    hold(new Promise((resolve) => (release = resolve)));
    vertical.click();
    expect(busy()).toBe(true);
    horizontal.click();
    expect(busy()).toBe(false);
    release();
    await settle();
    expect(menu()).toEqual([]);
    expect(file.switchTo).not.toHaveBeenCalled();
    expect(busy()).toBe(false);
  });

  it.each([
    ['another version is chosen', ID_C],
    ['a name is asked for', ID_A],
    ['it is taken down', ID_A],
  ])('gives up what it was asked when %s while the list is read', async (what, open) => {
    const { file, vertical, hold, now, busy, shape, toasts } = mounted([
      version(ID_A),
      version(ID_B, 'vertical'),
      version(ID_C),
    ]);
    let release!: () => void;
    hold(new Promise((resolve) => (release = resolve)));
    vertical.click();
    if (what.startsWith('another')) await file.switchTo(ID_C);
    else if (what.startsWith('a name')) file.stay();
    else shape.dispose();
    release();
    await settle();
    expect(now.id).toBe(open);
    expect(busy()).toBe(false);
    expect(toasts).toEqual([]);
  });

  it('leaves what others asked for alone when it is taken down', () => {
    const { file, shape } = mounted([version(ID_A)]);
    const goesOn = file.ask();
    shape.dispose();
    expect(goesOn()).toBe(true);
  });

  it.each(['the horizontal side is pressed', 'the studio is gone'])(
    'asks and says nothing when %s while the starts are read',
    async (what) => {
      let release!: () => void;
      const read = new Promise<void>((resolve) => (release = resolve));
      const { horizontal, vertical, menu, toasts, shape } = mounted(
        [version(ID_A)],
        ID_A,
        CREATED,
        () => 'It was deleted',
        () => read,
      );
      vertical.click();
      await settle();
      if (what.startsWith('the horizontal')) horizontal.click();
      else shape.element.remove();
      release();
      await settle();
      expect(menu()).toEqual([]);
      expect(toasts).toEqual([]);
    },
  );

  it('makes nothing from a menu left open by a studio that is gone', async () => {
    const { file, vertical, menu, shape } = mounted([version(ID_A)]);
    vertical.click();
    await settle();
    shape.dispose();
    shape.element.remove();
    menu()[0]!.click();
    expect(file.createVertical).not.toHaveBeenCalled();
  });

  it('starts a new horizontal version when the play has none', async () => {
    const { file, horizontal, toasts, busy } = mounted([version(ID_B, 'vertical')], ID_B);
    await settle();
    expect(horizontal.getAttribute('aria-disabled')).toBeNull();
    expect(horizontal.dataset.tip).toBeUndefined();
    horizontal.click();
    await settle();
    expect(file.switchTo).not.toHaveBeenCalled();
    expect(file.startHorizontal).toHaveBeenCalledExactlyOnceWith(expect.any(Function));
    expect(toasts).toEqual(['Started a new 16:9 version. The 9:16 version is unchanged.']);
    expect(busy()).toBe(false);
  });

  it('says nothing of a new horizontal version that was given up, and why one was refused', async () => {
    const { file, horizontal, toasts } = mounted([version(ID_B, 'vertical')], ID_B);
    file.startHorizontal.mockResolvedValueOnce(false);
    horizontal.click();
    await settle();
    expect(toasts).toEqual([]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    file.startHorizontal.mockRejectedValueOnce(new Error('Not saved'));
    horizontal.click();
    await settle();
    expect(toasts).toEqual(['Not saved']);
  });

  it('opens the horizontal version the play has got since', async () => {
    const versions = [version(ID_B, 'vertical')];
    const { file, horizontal } = mounted(versions, ID_B);
    await settle();
    versions.push(version(ID_A));
    horizontal.click();
    await settle();
    expect(file.switchTo).toHaveBeenCalledWith(ID_A, expect.any(Function));
    expect(file.startHorizontal).not.toHaveBeenCalled();
  });

  it('is busy until what it was asked is over', async () => {
    const { vertical, busy, now } = mounted([version(ID_A), version(ID_B, 'vertical')]);
    vertical.click();
    expect(busy()).toBe(true);
    await settle();
    expect(now.id).toBe(ID_B);
    expect(busy()).toBe(false);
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
