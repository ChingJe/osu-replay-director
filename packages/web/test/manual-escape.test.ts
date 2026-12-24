/** The order of what Esc closes while the manual is open, over each screen and each layer. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openManual, openShortcuts } from '../src/help/manual.ts';
import { listenToWindow } from '../src/play/playback-events.ts';
import type { PlayContext } from '../src/play/playback-types.ts';
import { holdHalfDone } from '../src/project/half-done.ts';
import { listenToKeys } from '../src/settings/settings-keys.ts';
import type { SettingsPage } from '../src/settings/settings-page.ts';
import { listenLibraryKeys } from '../src/shell/screen/library-input.ts';
import { StudioKeys } from '../src/studio/control/keys.ts';
import type { StudioKeysHost } from '../src/studio/control/keys.ts';
import { Renaming } from '../src/studio/timeline/renaming.ts';
import { trackHead } from '../src/studio/timeline/view-heads.ts';
import type { ViewModel } from '../src/studio/timeline/view-model.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { openDialog } from '../src/ui/dialog.ts';
import { closeWhenLeft } from '../src/ui/dismiss.ts';
import { openContextMenu } from '../src/ui/dropdown.ts';
import { playerFill } from '../src/ui/player-fill-list.ts';
import { holdPress } from '../src/ui/held-press.ts';
import { layerRow } from '../src/ui/layer-row.ts';
import { ThumbnailCanvas } from '../src/thumbnail/canvas-view.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';

// The list of players asks for them as it opens; no answer is needed here.
vi.mock('../src/ipc.ts', () => ({
  call: () => new Promise(() => {}),
  onEvent: vi.fn(),
  IpcCallError: class extends Error {},
}));

interface PageEvent {
  readonly type: string;
  readonly target: FakeElement;
  readonly key: string;
  readonly code: string;
  readonly defaultPrevented: boolean;
}
type Listener = (event: PageEvent) => void;
type Options = boolean | { capture?: boolean; signal?: AbortSignal };

/** One node of the way of an event, whose listeners know their phase and when they end. */
class PageNode {
  private readonly all: { type: string; listener: Listener; capture: boolean }[] = [];

  readonly addEventListener = (type: string, listener: Listener, options: Options = {}): void => {
    const { capture = false, signal } =
      typeof options === 'boolean' ? { capture: options } : options;
    if (signal?.aborted === true) return;
    const entry = { type, listener, capture };
    this.all.push(entry);
    signal?.addEventListener('abort', () => this.all.splice(this.all.indexOf(entry), 1));
  };

  run(event: PageEvent, capture: boolean): void {
    for (const entry of [...this.all]) {
      if (entry.type === event.type && entry.capture === capture) entry.listener(event);
    }
  }
}

let onWindow: PageNode;
let onDocument: PageNode;
let onBody: PageNode;

/** Sends a key the way of a browser: down to `target` (capture), then up again. */
function press(
  target: FakeElement,
  key = 'Escape',
  more: object = {},
  type = 'keydown',
): PageEvent {
  let stopped = false;
  let prevented = false;
  const event = {
    type,
    target,
    key,
    code: key,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    repeat: false,
    isComposing: false,
    get defaultPrevented() {
      return prevented;
    },
    preventDefault: () => (prevented = true),
    stopPropagation: () => (stopped = true),
    stopImmediatePropagation: () => (stopped = true),
    ...more,
  };
  const path: FakeElement[] = [];
  for (let at: FakeElement | null = target; at !== null; at = at.parent) path.push(at);
  const inner = path.filter((node) => node !== FakeElement.body);
  const steps = [
    () => onWindow.run(event, true),
    () => onDocument.run(event, true),
    () => onBody.run(event, true),
    ...inner.map((node) => () => {
      for (const listener of node.listeners.get(type) ?? []) listener(event as never);
    }),
    () => onBody.run(event, false),
    () => onDocument.run(event, false),
    () => onWindow.run(event, false),
  ];
  for (const step of steps) if (!stopped) step();
  return event;
}

const manualIsOpen = (): boolean => FakeElement.body.dataset.manual === 'open';

let lifetime: AbortController;

beforeEach(() => {
  installFakeDom();
  lifetime = new AbortController();
  onWindow = new PageNode();
  onDocument = new PageNode();
  onBody = new PageNode();
  document.createElement = ((tag: string) =>
    Object.assign(new FakeElement(tag), {
      value: '',
      select: () => {},
      getContext: () => null,
    })) as never;
  document.addEventListener = onDocument.addEventListener as never;
  FakeElement.body.addEventListener = onBody.addEventListener as never;
  vi.stubGlobal('window', {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: onWindow.addEventListener,
    setTimeout: () => 0,
    clearTimeout: () => {},
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('HTMLElement', FakeElement);
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('getComputedStyle', () => ({}));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
});
afterEach(() => {
  // The manual is one for the whole program: none may be left open for the next test.
  FakeElement.body.querySelector('[data-manual="close"]')?.click();
  press(FakeElement.body, 'Escape', {}, 'keyup');
  lifetime.abort();
  vi.unstubAllGlobals();
});

function add(tag: string, attributes: Record<string, string> = {}): FakeElement {
  const element = new FakeElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  FakeElement.body.append(element);
  return element;
}

function studio(more: object = {}) {
  const deselectAll = vi.fn();
  const cancelDrag = vi.fn(() => false);
  const runTimeline = vi.fn();
  const host = {
    isOpen: () => true,
    state: { selected: { clips: [] }, hasSelection: true, dragging: false, deselectAll },
    nudging: { active: false, end: () => {}, cancel: () => false },
    workspaces: { thumbnail: false, key: () => false, escape: () => {} },
    zoom: { key: () => false },
    monitor: { focused: false, cancel: () => false },
    timeline: { dragging: false, razorOn: false, cancel: cancelDrag, setRazor: () => {} },
    preview: { playing: false, pause: () => {} },
    act: () => {},
    runTimeline,
    ...more,
  };
  const keys = new StudioKeys(host as unknown as StudioKeysHost);
  onDocument.addEventListener('keydown', (event) => keys.key(event as never), {
    signal: lifetime.signal,
  });
  return { deselectAll, cancelDrag, runTimeline };
}

function player() {
  const run = vi.fn();
  listenToWindow(
    {
      controller: { run },
      fullScreen: { subscribe: () => () => {} },
      chrome: { stage: new FakeElement('div') },
      signal: lifetime.signal,
      wake: () => {},
    } as unknown as PlayContext,
    async () => {},
  );
  return run;
}

function settings() {
  const search = Object.assign(add('input', { type: 'search' }), { value: '' });
  const close = vi.fn();
  const clearSearch = vi.fn(() => (search.value = ''));
  listenToKeys(lifetime.signal, { search, clearSearch } as unknown as SettingsPage, close);
  return { search, close, clearSearch };
}

describe('Esc with the focus on the screen behind the open manual', () => {
  it('closes the manual, then does the studio’s own', () => {
    const { deselectAll } = studio();
    const back = player();
    const timeline = add('div', { tabindex: '0' });
    openManual('studio');
    press(timeline);
    expect(manualIsOpen()).toBe(false);
    expect(deselectAll).not.toHaveBeenCalled();
    press(timeline);
    expect(deselectAll).toHaveBeenCalledOnce();
    expect(back).not.toHaveBeenCalled();
  });

  it('closes the manual, then leaves the player', () => {
    const run = player();
    openManual('studio');
    press(FakeElement.body, 'Escape', { shiftKey: true });
    expect(manualIsOpen()).toBe(false);
    expect(run).not.toHaveBeenCalled();
    press(FakeElement.body);
    expect(run).toHaveBeenCalledExactlyOnceWith({ type: 'back' });
  });

  it('closes the manual, then the settings', () => {
    const { close } = settings();
    openManual('studio');
    press(FakeElement.body);
    expect(manualIsOpen()).toBe(false);
    expect(close).not.toHaveBeenCalled();
    press(FakeElement.body);
    expect(close).toHaveBeenCalledOnce();
  });

  it('closes the manual over the library, before a list drops what it has ticked', () => {
    listenLibraryKeys(add('input') as unknown as HTMLInputElement, () => {}, lifetime.signal);
    const list = add('div', { tabindex: '0' });
    const clear = vi.fn((event: { stopPropagation(): void }) => event.stopPropagation());
    list.addEventListener('keydown', clear);
    openManual('studio');
    press(list);
    expect(manualIsOpen()).toBe(false);
    expect(clear).not.toHaveBeenCalled();
    press(list);
    expect(clear).toHaveBeenCalledOnce();
  });

  it('closes the manual from a field that only keeps its typing from the studio', () => {
    studio();
    const field = Object.assign(add('input', { type: 'text' }), { value: 'typed' });
    field.addEventListener('keydown', (event) => event.stopPropagation());
    openManual('studio');
    press(field);
    expect(manualIsOpen()).toBe(false);
    expect(field.value).toBe('typed');
  });

  it('does one thing for a key held down', () => {
    const { close } = settings();
    openManual('studio');
    press(FakeElement.body);
    press(FakeElement.body, 'Escape', { repeat: true });
    press(FakeElement.body, 'Escape', { repeat: true });
    expect(manualIsOpen()).toBe(false);
    expect(close).not.toHaveBeenCalled();
    press(FakeElement.body, 'Escape', {}, 'keyup');
    press(FakeElement.body);
    expect(close).toHaveBeenCalledOnce();
  });

  it('leaves the manual open at an Esc held down since it closed what was over it', () => {
    const { close } = settings();
    openManual('studio');
    press(FakeElement.body, 'Escape', { repeat: true });
    expect(manualIsOpen()).toBe(true);
    expect(close).not.toHaveBeenCalled();
  });

  it('leaves every other key to the screen', () => {
    const run = player();
    openManual('studio');
    press(FakeElement.body, 'Space');
    expect(run).toHaveBeenCalledExactlyOnceWith({ type: 'playPause' });
    expect(manualIsOpen()).toBe(true);
  });
});

describe('Esc with the focus in the manual', () => {
  it('empties the search first, then closes the manual, and never reaches the screen', () => {
    const run = player();
    openManual('studio');
    const search = FakeElement.body.querySelector('[data-manual="search"]')!;
    Object.assign(search, { value: 'mixer' });
    press(search);
    expect(search).toMatchObject({ value: '' });
    expect(manualIsOpen()).toBe(true);
    press(search);
    expect(manualIsOpen()).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('Esc with the list of players looked up before open', () => {
  function openList() {
    const parts = playerFill({
      key: 'esc',
      kept: () => undefined,
      marker: ['data-studio', 'player-fill'],
      choose: () => {},
      toast: () => {},
    });
    const button = parts.button as unknown as FakeElement;
    const head = add('div');
    head.append(button);
    parts.under(head as unknown as HTMLElement);
    button.click();
    const list = FakeElement.body.querySelector('.player-fill')!;
    return { button, list, search: list.querySelector('input')! };
  }

  it('closes the list alone from inside it', () => {
    const { list, search } = openList();
    openManual('studio');
    press(search);
    expect(list.isConnected).toBe(false);
    expect(manualIsOpen()).toBe(true);
  });

  it.each(['its button', 'the page'])('leaves it open from %s', (place) => {
    const { button, list } = openList();
    openManual('studio');
    press(place === 'the page' ? FakeElement.body : button);
    expect(manualIsOpen()).toBe(false);
    expect(list.isConnected).toBe(true);
  });
});

describe('what goes before the open manual at Esc', () => {
  /** Presses Esc on `target` twice: the layer goes first, the manual second, the studio stays. */
  function closesFirst(target: () => FakeElement, isGone: () => boolean): void {
    const { deselectAll } = studio();
    expect(isGone()).toBe(false);
    press(target());
    expect(isGone()).toBe(true);
    expect(manualIsOpen()).toBe(true);
    press(FakeElement.body, 'Escape', {}, 'keyup');
    press(FakeElement.body);
    expect(manualIsOpen()).toBe(false);
    expect(deselectAll).not.toHaveBeenCalled();
  }

  it('an open menu', () => {
    openManual('studio');
    openContextMenu([{ name: 'a', label: 'a', icon: null, run: () => {} }], 0, 0);
    closesFirst(
      () => FakeElement.focused!,
      () => FakeElement.body.querySelector('.menu') === null,
    );
  });

  it.each([
    ['its button', 'button'],
    ['the page', 'body'],
    ['the manual', 'section'],
  ])('a popup, with the focus on %s', (_, place) => {
    const button = add('button', { 'aria-expanded': 'true' });
    const popup = add('div');
    const open = new AbortController();
    closeWhenLeft(
      (target) => target === (button as never) || target === (popup as never),
      () => {
        open.abort();
        popup.remove();
      },
      open.signal,
    );
    openManual('studio');
    const focused = {
      button,
      body: FakeElement.body,
      section: FakeElement.body.querySelector('[data-topic="studio"]')!,
    };
    closesFirst(
      () => focused[place as keyof typeof focused],
      () => !popup.isConnected,
    );
  });

  /** A popup that notes how it was closed: turned away from, or by its own Esc. */
  function popup() {
    const element = add('div', { tabindex: '-1' });
    const open = new AbortController();
    const closed: string[] = [];
    const close = (how: string): void => {
      open.abort();
      element.remove();
      closed.push(how);
    };
    closeWhenLeft((target) => target === (element as never), close, open.signal);
    return { element, closed, close, signal: open.signal };
  }

  it('a popup that has the focus, by its own Esc', () => {
    const { element, closed, close } = popup();
    element.addEventListener('keydown', (event) => {
      event.stopPropagation();
      close('own');
    });
    openManual('studio');
    closesFirst(
      () => element,
      () => closed.length > 0,
    );
    expect(closed).toEqual(['own']);
  });

  it('two popups, the one on top first', () => {
    const under = popup();
    const top = popup();
    openManual('studio');
    press(FakeElement.body);
    expect(top.closed).toEqual(['pointer']);
    expect(under.closed).toEqual([]);
    closesFirst(
      () => FakeElement.body,
      () => under.closed.length > 0,
    );
  });

  it('a popup opened before the manual that takes Esc on the body itself', () => {
    const { closed, close, signal } = popup();
    onBody.addEventListener(
      'keydown',
      (event) => {
        const { preventDefault, stopPropagation } = event as unknown as KeyboardEvent;
        preventDefault();
        stopPropagation();
        close('own');
      },
      { capture: true, signal },
    );
    openManual('studio');
    closesFirst(
      () => FakeElement.body,
      () => closed.length > 0,
    );
    expect(closed).toEqual(['own']);
  });

  it('a popup, before a search with text, which keeps its text', () => {
    const { search, clearSearch } = settings();
    search.value = 'cursor';
    const { closed } = popup();
    openManual('studio');
    // The browser empties the field unless the key is taken from it.
    expect(press(search).defaultPrevented).toBe(true);
    expect(closed).toEqual(['pointer']);
    expect(clearSearch).not.toHaveBeenCalled();
    expect(manualIsOpen()).toBe(true);
  });

  it('a text being typed on the thumbnail', () => {
    const commit = vi.fn();
    const element = { id: 't', type: 'text', name: 'Title', text: 'Mine', h: 40, style: {} };
    const canvas = new ThumbnailCanvas({
      scene: () => ({ design: { layers: [element] }, data: {} }),
      select: () => {},
      committed: () => element,
      commit,
    } as never);
    Reflect.set(canvas, 'boxes', new Map([['t', { x: 0, y: 0, w: 200, h: 40 }]]));
    FakeElement.body.append(canvas.element as unknown as FakeElement);
    canvas.editText('t');
    const field = FakeElement.body.querySelector('[data-thumb="inline"]')!;
    Object.assign(field, { value: 'Other' });
    openManual('studio');
    closesFirst(
      () => field,
      () => !canvas.editing,
    );
    expect(commit).not.toHaveBeenCalled();
    canvas.dispose();
  });

  it('a dialog and the sheet of shortcuts, which the browser closes', () => {
    openManual('studio');
    const { dialog, close } = openDialog({ title: 'Files', name: 'files' });
    for (const target of [dialog as unknown as FakeElement, FakeElement.body]) {
      expect(press(target).defaultPrevented).toBe(false);
      expect(manualIsOpen()).toBe(true);
    }
    close();
    dialog.remove();
    openShortcuts(null);
    const sheet = FakeElement.body.querySelector('[data-dialog="shortcuts"]')!;
    expect(press(sheet).defaultPrevented).toBe(false);
    expect(manualIsOpen()).toBe(true);
    openShortcuts(null);
  });

  it('a name being typed', () => {
    const redraw = vi.fn();
    const row = layerRow({
      id: 'a',
      name: 'Title',
      detail: '',
      selected: false,
      visible: true,
      locked: false,
      canHide: true,
      select: () => {},
      toggle: () => {},
      rename: () => {},
      redraw,
    }) as unknown as FakeElement;
    FakeElement.body.append(row);
    row.querySelector('.studio-layer__name')!.dispatch('dblclick');
    const input = row.querySelector('input')!;
    Object.assign(input, { value: 'Other' });
    openManual('studio');
    closesFirst(
      () => input,
      () => redraw.mock.calls.length > 0,
    );
  });

  it('a track’s name being typed', () => {
    const render = vi.fn();
    const renaming = new Renaming({ state: {} as StudioState, render, rendering: () => false });
    renaming.start('V1');
    render.mockClear();
    const head = trackHead(
      { renaming: 'V1', open: new Set(), selection: { tracks: [] } } as unknown as ViewModel,
      { kind: 'track', label: 'V1', track: { id: 'V1', kind: 'video', name: 'Mine' } } as never,
    ) as unknown as FakeElement;
    head.addEventListener('keydown', (event) => renaming.key(event as never));
    FakeElement.body.append(head);
    openManual('studio');
    closesFirst(
      () => head.querySelector('input')!,
      () => render.mock.calls.length > 0,
    );
    expect(renaming.id).toBeNull();
  });

  it('a search with text, whose text the key empties', () => {
    const { search, clearSearch, close } = settings();
    search.value = 'cursor';
    openManual('studio');
    press(search);
    expect(clearSearch).toHaveBeenCalledOnce();
    expect(manualIsOpen()).toBe(true);
    press(search);
    expect(manualIsOpen()).toBe(false);
    expect(close).not.toHaveBeenCalled();
  });

  it('a text an input method is still composing', () => {
    openManual('studio');
    press(add('input'), 'Escape', { isComposing: true });
    expect(manualIsOpen()).toBe(true);
  });

  it('the drag of a slider or a number', () => {
    openManual('studio');
    let back = false;
    const letGo = holdPress({
      drop: () => {},
      takeBack: () => {
        back = true;
        letGo();
      },
    });
    closesFirst(
      () => FakeElement.body,
      () => back,
    );
  });

  it('a drag on the timeline, which the studio takes back', () => {
    const letGo = holdHalfDone({ drop: () => {}, leave: () => {} });
    const { cancelDrag, deselectAll } = studio();
    cancelDrag.mockImplementation(() => {
      letGo();
      return true;
    });
    openManual('studio');
    press(FakeElement.body);
    expect(cancelDrag).toHaveBeenCalledOnce();
    expect(manualIsOpen()).toBe(true);
    press(FakeElement.body);
    expect(manualIsOpen()).toBe(false);
    expect(deselectAll).not.toHaveBeenCalled();
  });
});
