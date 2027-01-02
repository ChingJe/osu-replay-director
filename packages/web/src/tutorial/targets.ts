// Where the things a tutorial points at are on the page. They are found by their ids and their
// `data-` attributes, never by a style's class or by their words.
import type { Box } from './placing.ts';

export const TARGETS = {
  beatmaps: '#beatmap-sets [data-set-id]',
  'beatmaps-tab': '[role="tab"][data-tab="beatmaps"]',
  'replays-tab': '[role="tab"][data-tab="replays"]',
  replays: '#replay-table [data-replay]',
  'row-play': '#detail [data-action="play-replay"]',
  'play-best': '#detail [data-action="play-best"]',
  'replay-play': '#replay-panel [data-action="play-replay"]',
  'replay-studio': '#replay-panel [data-action="open-replay-in-studio"]',
  'edit-video': '[data-player="studio"][aria-pressed="false"]',
  'layouts-tab': '[role="tab"][data-tab="layouts"]',
  layouts: '[data-layout-preset]',
  play: '[data-player="play"]',
  'shape-vertical': '[data-shape="vertical"]',
  platforms: '[data-select="platform-areas"]',
  'platform-list': '[data-select="platform-areas"] [role="option"]',
  ruler: '[data-lane="ruler"]',
  'start-here': '[data-studio="start-here"]',
  'start-here-item': '[role="menu"] [data-item="start-here"]',
  'end-here': '[data-studio="end-here"]',
  'end-here-item': '[role="menu"] [data-item="end-here"]',
  'more-tools': '[data-studio="more"]',
  monitor: '[data-studio="monitor"]',
  timeline: '[data-studio="timeline-scroll"]',
  'style-fold': '[data-studio="fold-style"][aria-expanded="false"]',
  styles: '[data-studio="style-picker"] [data-style]',
  'theme-accent': '[data-studio="theme-swatch"]',
  'save-preset': '[data-studio="save-layout-preset"]',
  'preset-name': 'dialog[open] [data-field="layout-preset-name"]',
  'preset-confirm': 'dialog[open] [data-action="confirm"]:enabled',
  'player-card': '[data-clip="player-card"]',
  'player-select': '[data-studio="player-select"]',
  'player-fill': '[data-studio="player-fill"]',
  'known-players': '[data-list="player-fill"] [data-player]',
  'player-name': '[data-prop="player:name"]',
  'picture-choose': '[data-asset-pick="avatar"]',
  'picture-frame': '[data-studio="player-frame-avatar"]',
  razor: '[data-studio="razor-tool"]',
  'select-tool': '[data-studio="select-tool"]',
  playfield: '[data-clip][data-kind="playfield"]',
  'ripple-item': '[role="menu"] [data-item="ripple"]',
  undo: '[data-studio="undo"]',
  'export-open': '#export-video-button',
  'export-start': 'dialog[open] #export-start',
  'close-window': 'dialog[open] [aria-label="Close"]',
} as const;

export type TargetName = keyof typeof TARGETS;

/** The video's picture, which nothing is put over. */
const PICTURES = '[data-tour="picture"], [data-studio="monitor"]';

export function elementsOf(name: TargetName): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(TARGETS[name])].filter((element) =>
    element.checkVisibility(),
  );
}

const clipping = new WeakMap<Element, readonly Element[]>();

/** What holds `element` and cuts off what sticks out of it. */
function clippersOf(element: Element): readonly Element[] {
  const known = clipping.get(element);
  if (known !== undefined) return known;
  const found: Element[] = [];
  // An open list or menu is fixed in the window, out of what its ancestors cut off.
  let fixed = getComputedStyle(element).position === 'fixed';
  for (let node = element.parentElement; node !== null && !fixed; node = node.parentElement) {
    const { overflowX, overflowY, position } = getComputedStyle(node);
    if (overflowX !== 'visible' || overflowY !== 'visible') found.push(node);
    fixed = position === 'fixed';
  }
  clipping.set(element, found);
  return found;
}

/** What can be seen of `element`, in CSS pixels of the window; null when nothing can. */
function visibleBox(element: Element): Box | null {
  let { left, top, right, bottom } = element.getBoundingClientRect();
  for (const holder of clippersOf(element)) {
    const edge = holder.getBoundingClientRect();
    left = Math.max(left, edge.left);
    top = Math.max(top, edge.top);
    right = Math.min(right, edge.right);
    bottom = Math.min(bottom, edge.bottom);
  }
  left = Math.max(left, 0);
  top = Math.max(top, 0);
  right = Math.min(right, window.innerWidth);
  bottom = Math.min(bottom, window.innerHeight);
  return right - left < 1 || bottom - top < 1
    ? null
    : { x: left, y: top, w: right - left, h: bottom - top };
}

/** The box around everything `name` stands for that can be seen; null when nothing can. */
export function boxOf(name: TargetName): Box | null {
  const boxes = elementsOf(name).flatMap((element) => visibleBox(element) ?? []);
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((box) => box.x + box.w)) - x,
    h: Math.max(...boxes.map((box) => box.y + box.h)) - y,
  };
}

/** The open menu or list `name` stands for something in; null when it is in none. */
export function menuBoxOf(name: TargetName): Box | null {
  const menu = elementsOf(name)[0]?.closest('[role="menu"], [role="listbox"]') ?? null;
  // A list that is part of the page is not over it.
  return menu !== null && getComputedStyle(menu).position === 'fixed' ? visibleBox(menu) : null;
}

function boxes(root: ParentNode, selector: string): Box[] {
  return [...root.querySelectorAll<HTMLElement>(selector)]
    .filter((element) => element.checkVisibility())
    .flatMap((element) => visibleBox(element) ?? []);
}

export function pictureBoxes(): Box[] {
  return boxes(document, PICTURES);
}

/** The controls in `root`, which a card covers only when it has to. */
export function controlBoxes(root: ParentNode): Box[] {
  return boxes(root, 'button, input, [role="tab"], [role="slider"]');
}

/** The words in `root`, a box for each run of them. */
export function wordBoxes(root: Node): Box[] {
  const found: Box[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const holder = node.parentElement;
    if (holder === null || node.nodeValue!.trim() === '') continue;
    if (holder.closest('.tour-layer') !== null || !holder.checkVisibility()) continue;
    if (visibleBox(holder) === null) continue;
    range.selectNodeContents(node);
    const { x, y, width, height } = range.getBoundingClientRect();
    found.push({ x, y, w: width, h: height });
  }
  return found;
}

/** Scrolls what `name` stands for into view, when it is one thing that is cut off or nothing of it is seen. */
export function reveal(name: TargetName): void {
  const [element, ...more] = elementsOf(name);
  if (element === undefined || (more.length > 0 && boxOf(name) !== null)) return;
  const seen = visibleBox(element);
  const { width, height } = element.getBoundingClientRect();
  if (seen === null || seen.w < width - 1 || seen.h < height - 1) {
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

export function boxOfElement(element: Element): Box | null {
  return visibleBox(element);
}
