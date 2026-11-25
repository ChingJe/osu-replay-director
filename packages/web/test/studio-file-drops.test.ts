/**
 * What `FileDrops` does with the events of a drag of one of the studio's items: the marks stay
 * while the drag is over a place, go when it ends wherever it ends (also when nothing took it, so
 * that no `drop` came), and a drag whose id is not the one in progress is not taken.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const marks = { shown: 0, cleared: 0, last: '' };

vi.mock('../src/studio/drop/drop-marks.ts', () => ({
  DropMarks: class {
    show(mark: { text: string }): void {
      marks.shown += 1;
      marks.last = mark.text;
    }
    clear(): void {
      marks.cleared += 1;
    }
  },
}));
vi.mock('../src/studio/drop/item-drop.ts', () => ({
  // A sound over the monitor: refused, as it cannot be shown on screen.
  previewItemOnMonitor: () => ({
    text: 'Sound cannot be shown on screen',
    denied: true,
    box: null,
  }),
  previewItemOnTimeline: () => {
    throw new Error('not over the timeline');
  },
}));

const { FileDrops } = await import('../src/studio/drop/file-drops.ts');
const { ITEM_DRAG_TYPE, activeItemDrag, startItemDrag } =
  await import('../src/studio/drop/item-drag.ts');
type FileDropsHost = import('../src/studio/drop/file-drops.ts').FileDropsHost;

type Handler = (event: unknown) => void;
const handlers = new Map<string, Handler[]>();
class FakeNode {}
const monitorNode = new FakeNode();
const monitor = { contains: (node: unknown) => node === monitorNode };
const none = { contains: () => false };
const libraryNode = new FakeNode();
const library = { contains: (node: unknown) => node === libraryNode };
let layoutsShown = false;

function fire(type: string, event: object): void {
  for (const handler of handlers.get(type) ?? []) handler(event);
}

interface Data {
  types: string[];
  dropEffect: string;
  setData(type: string): void;
  effectAllowed: string;
}

function data(types: string[] = []): Data {
  return {
    types,
    dropEffect: 'copy',
    effectAllowed: '',
    setData(type: string) {
      this.types.push(type);
    },
  };
}

/** Starts a drag of a sound row; returns the data the browser would carry. */
function startDrag(): Data {
  const transfer = data();
  startItemDrag(
    { dataTransfer: transfer } as unknown as DragEvent,
    { kind: 'file', sha256: 'x' },
    null,
  );
  return transfer;
}

function overMonitor(transfer: Data): void {
  fire('dragover', {
    target: monitorNode,
    dataTransfer: transfer,
    clientX: 100,
    clientY: 100,
    preventDefault: () => {},
  });
}

let drops: InstanceType<typeof FileDrops>;
const host = {
  active: () => true,
  state: { committed: {} },
  params: () => ({}),
  scene: () => 'gameplay',
  regions: { screen: none, timeline: none, monitor, library },
  site: () => null,
  monitorPoint: () => ({ x: 0, y: 0 }),
  showBox: () => {},
  mediaTab: () => false,
  layoutsTab: () => layoutsShown,
  drop: () => {},
  itemContext: () => ({}),
  dropItem: vi.fn(),
} as unknown as FileDropsHost;

beforeEach(() => {
  handlers.clear();
  marks.shown = 0;
  marks.cleared = 0;
  marks.last = '';
  layoutsShown = false;
  vi.stubGlobal('window', {
    innerWidth: 1000,
    innerHeight: 800,
    addEventListener: (type: string, handler: Handler) => {
      handlers.set(type, [...(handlers.get(type) ?? []), handler]);
    },
  });
  vi.stubGlobal('Node', FakeNode);
  vi.stubGlobal('document', { querySelector: () => null });
  drops = new FileDrops(host);
});

afterEach(() => {
  drops.dispose();
  vi.unstubAllGlobals();
});

describe('FileDrops: the drag of an item', () => {
  it('shows the marks over the monitor and refuses the drop of a sound', () => {
    const transfer = startDrag();
    overMonitor(transfer);
    expect(marks.shown).toBe(1);
    expect(transfer.dropEffect).toBe('none');
  });

  it('takes the marks away at the end of a drag nothing took (no drop comes)', () => {
    const transfer = startDrag();
    overMonitor(transfer);
    const before = marks.cleared;
    fire('dragend', {});
    expect(marks.cleared).toBe(before + 1);
    expect(activeItemDrag()).toBeNull();
  });

  it('takes the marks away when the pointer leaves the window', () => {
    const transfer = startDrag();
    overMonitor(transfer);
    const before = marks.cleared;
    fire('dragleave', { relatedTarget: null, clientX: -1, clientY: 50 });
    expect(marks.cleared).toBe(before + 1);
    // Leaving one element for another keeps them.
    fire('dragleave', { relatedTarget: monitorNode, clientX: 50, clientY: 50 });
    expect(marks.cleared).toBe(before + 1);
  });

  it('forgets a stale drag when one of another id comes, and does not take it', () => {
    startDrag();
    // The drag of another window: an item type with an id this window never made.
    const foreign = data([`${ITEM_DRAG_TYPE}someone-else`]);
    overMonitor(foreign);
    expect(marks.shown).toBe(0);
    expect(activeItemDrag()).toBeNull();
    const drop = vi.mocked(host.dropItem);
    fire('drop', {
      target: monitorNode,
      dataTransfer: foreign,
      clientX: 1,
      clientY: 1,
      preventDefault: () => {},
    });
    expect(drop).not.toHaveBeenCalled();
  });

  it('is replaced by a drag that starts while another was never ended', () => {
    const first = startDrag();
    const second = startDrag();
    overMonitor(second);
    expect(marks.shown).toBe(1);
    // The first one's data is of an id no longer in progress.
    overMonitor(first);
    expect(marks.shown).toBe(1);
  });
});

describe('FileDrops: files over the library panel', () => {
  const files = (kinds: string[]): Data =>
    ({
      ...data(['Files']),
      items: kinds.map((type) => ({ kind: 'file', type })),
    }) as Data;
  const overLibrary = (transfer: Data): void =>
    fire('dragover', {
      target: libraryNode,
      dataTransfer: transfer,
      clientX: 5,
      clientY: 5,
      preventDefault: () => {},
    });

  it('lights the panel for a file of no known type on the Layouts tab', () => {
    layoutsShown = true;
    overLibrary(files(['']));
    expect(marks.last).toBe('Import layout preset');
    overLibrary(files(['', '']));
    expect(marks.last).toBe('Import layout presets');
  });

  it('keeps the window mark for pictures on the Layouts tab, and off other tabs', () => {
    layoutsShown = true;
    overLibrary(files(['image/png']));
    expect(marks.last).toContain('Import');
    expect(marks.last).not.toContain('layout preset');
    layoutsShown = false;
    overLibrary(files(['']));
    expect(marks.last).not.toContain('layout preset');
  });

  it('takes the marks away at any drop, also one the panel stops itself', () => {
    layoutsShown = true;
    const before = marks.cleared;
    // The window's capture listener is the first to hear it.
    fire('drop', { target: libraryNode, dataTransfer: files(['']), preventDefault: () => {} });
    expect(marks.cleared).toBeGreaterThan(before);
  });
});
