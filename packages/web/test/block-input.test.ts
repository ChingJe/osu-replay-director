import { afterEach, expect, it, vi } from 'vitest';

const opened = vi.hoisted(() => ({ dialogs: [] as object[] }));
vi.mock('../src/ui/dialog.ts', () => ({
  openDialog: () => {
    const dialog = { querySelector: () => ({ remove: () => {} }) };
    opened.dialogs.push(dialog);
    return { dialog, body: { append: () => {} }, close: () => {} };
  },
}));
vi.mock('../src/dom.ts', () => ({ el: () => ({}) }));

const { blockInput, installInputBlock } = await import('../src/ui/block-input.ts');

afterEach(() => vi.restoreAllMocks());

const TYPES = ['keydown', 'paste', 'pointerdown', 'click', 'wheel', 'dragover', 'drop'];

/** A window whose events come from inside `dialog` (null: from the page itself). */
function pageWindow() {
  const page = new EventTarget();
  installInputBlock(page as unknown as Window);
  const heard: string[] = [];
  for (const type of TYPES) {
    page.addEventListener(type, () => heard.push(type), { capture: true });
  }
  const send = (type: string, dialog: object | null = null) => {
    const event = new Event(type, { cancelable: true });
    const dataTransfer = { dropEffect: 'copy' };
    Object.defineProperties(event, {
      target: { value: { closest: () => dialog } },
      dataTransfer: { value: type === 'dragover' || type === 'drop' ? dataTransfer : undefined },
    });
    page.dispatchEvent(event);
    return { prevented: event.defaultPrevented, dropEffect: dataTransfer.dropEffect };
  };
  return { heard, send };
}

it('lets no key, press, wheel, paste or drop reach the page until it is released', () => {
  const { heard, send } = pageWindow();
  const unblock = blockInput('Busy');
  for (const type of TYPES) expect(send(type).prevented, type).toBe(true);
  expect(send('dragover').dropEffect).toBe('none');
  expect(send('keydown', opened.dialogs.at(-1)!).prevented).toBe(true);
  expect(heard).toEqual([]);
  unblock();
  for (const type of TYPES) expect(send(type).prevented, type).toBe(false);
  expect(heard).toEqual(TYPES);
});

it('leaves a question that opened over it to be answered', () => {
  const { heard, send } = pageWindow();
  const unblock = blockInput('Busy');
  expect(send('click', { question: true }).prevented).toBe(false);
  expect(heard).toEqual(['click']);
  unblock();
});
