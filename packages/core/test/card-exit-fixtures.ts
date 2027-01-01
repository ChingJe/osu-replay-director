/**
 * The cards on their way out: their frames at moments of a clip, and which of the nodes of a
 * frame can still be seen.
 */
import { cardValues } from '../src/style-folders/look-request.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { paramValues } from '../src/style-packs/run/param-values.ts';
import { scenePlayData } from '../src/style-packs/run/scene-play.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import { themeValues } from '../src/style-packs/run/theme-values.ts';
import { sceneClock, sceneTimingOf } from '../src/style-packs/scene-timing.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { lookOfCard } from './card-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

/** Every card that has an `Exit`, which is all but the vertical beatmap cards. */
export const EXITING_CARDS = CARD_MANIFESTS.filter((manifest) =>
  manifest.params?.some(({ key }) => key === 'exit'),
);

export function exitsOf(manifest: StylePackManifest): { value: string; label: string }[] {
  const param = manifest.params?.find(({ key }) => key === 'exit');
  return param?.kind === 'enum' ? param.choices : [];
}

/** The other play of a card of two: another player with other mods, ahead of the one of `data`. */
const otherOf = (data: SceneData): SceneData => ({
  ...data,
  player: { ...data.player, name: 'Marlowick' },
  play: {
    ...data.play,
    score: data.play.score + 84_330,
    pp: data.play.pp === null ? null : data.play.pp + 56,
    mods: [{ acronym: 'HR' }],
  },
});

/** The frames of `manifest` leaving by `exit` for `data`, by the time into a clip `length` ms long. */
export function exitFrames(manifest: StylePackManifest, exit: string, data: SceneData) {
  const { theme } = lookOfCard(manifest.id);
  const params = paramValues(manifest, { exit }, theme);
  const timing = sceneTimingOf({ ...manifest, scene: manifest.scene! }, params);
  return {
    timing,
    at(time: number, length: number): FrameNode[] {
      const clock = sceneClock(timing, time, length);
      const values =
        manifest.plays === undefined
          ? sceneValues(data)
          : cardValues({ data, second: otherOf(data) });
      values.set('scene.time', clock.time);
      values.set('scene.length', clock.length);
      return frameOf(manifest, {
        values: Object.fromEntries(values),
        params: Object.fromEntries(params),
        theme: Object.fromEntries(themeValues(theme)),
        time: clock.time,
        play: scenePlayData(clock),
        box: manifest.box,
      });
    },
  };
}

/** `x' = a x + c y + e`, `y' = b x + d y + f`. */
type Matrix = readonly [number, number, number, number, number, number];
type Box = readonly [left: number, top: number, right: number, bottom: number];

const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Where the node's own coordinates are in its parent's. */
function placeOf(node: FrameNode): Matrix {
  const [dx, dy] = node.translate ?? [0, 0];
  const turn = (node.rotation * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const about: Matrix = [
    cos * node.scaleX,
    sin * node.scaleX,
    -sin * node.scaleY,
    cos * node.scaleY,
    node.x + dx + node.originX,
    node.y + dy + node.originY,
  ];
  return times(about, [1, 0, 0, 1, -node.originX, -node.originY]);
}

function boundsOf(m: Matrix, [left, top, right, bottom]: Box): Box {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const x of [left, right]) {
    for (const y of [top, bottom]) {
      xs.push(m[0] * x + m[2] * y + m[4]);
      ys.push(m[1] * x + m[3] * y + m[5]);
    }
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const overlap = (a: Box, b: Box): Box => [
  Math.max(a[0], b[0]),
  Math.max(a[1], b[1]),
  Math.min(a[2], b[2]),
  Math.min(a[3], b[3]),
];

/** Less than this of a px of an area shows nothing. */
const NOTHING = 0.01;
const emptyBox = ([left, top, right, bottom]: Box): boolean =>
  right - left <= NOTHING || bottom - top <= NOTHING;

const clear = (paint: unknown): boolean =>
  paint === null || (typeof paint === 'object' && (paint as { a?: number }).a === 0);

/** The box of the glyphs of a text, as the renderer places it, with room for its edges. */
function textInk(node: Extract<FrameNode, { type: 'text' }>): Box {
  const { width, height, textWidth, size, align, valign, ascent, descent } = node;
  const share = { left: 0, center: 0.5, right: 1 }[align];
  const left = (width - textWidth) * share;
  const font = ascent + descent;
  const top = {
    top: 0,
    middle: (height - font) / 2,
    bottom: height - font,
    baseline: height - ascent,
  }[valign];
  const lines = node.lines.map(({ y, height: high }) => y + high);
  const room = size / 8;
  return [left - room, top - room, left + textWidth + room, Math.max(top + font, ...lines) + room];
}

/** What a node that is not a group draws, in its own coordinates; null when it draws nothing. */
function inkOf(node: Exclude<FrameNode, { type: 'group' }>): Box | null {
  if (node.type === 'text') {
    if (node.text === '' || (clear(node.colour) && node.plate === undefined)) return null;
    return textInk(node);
  }
  if (node.type === 'polygon') {
    if (node.points.length < 4 || (clear(node.fill) && node.stroke === null)) return null;
    const xs = node.points.filter((_, i) => i % 2 === 0);
    const ys = node.points.filter((_, i) => i % 2 === 1);
    const half = (node.stroke?.width ?? 0) / 2;
    return [
      Math.min(...xs) - half,
      Math.min(...ys) - half,
      Math.max(...xs) + half,
      Math.max(...ys) + half,
    ];
  }
  if (node.type !== 'image' && clear(node.fill) && node.stroke === null) return null;
  return node.width <= NOTHING || node.height <= NOTHING ? null : [0, 0, node.width, node.height];
}

/**
 * The box round a card `width` × `height` that a video can show of it drawn smaller or placed in
 * another frame: three times its size, which holds it at a third, and as high as a vertical frame
 * shows round a horizontal card.
 */
export function aroundCard({ width, height }: Readonly<{ width: number; height: number }>): Box {
  const high = Math.max(3 * height, (width * 16) / 9);
  return [-width, (height - high) / 2, 2 * width, (height + high) / 2];
}

/** What each node of `nodes` shows inside `view`, in the card's px. */
export function shownBoxes(nodes: readonly FrameNode[], view: Box): { id: string; box: Box }[] {
  const found: { id: string; box: Box }[] = [];
  const visit = (list: readonly FrameNode[], outer: Matrix, clip: Box, opacity: number) => {
    for (const node of list) {
      const own = opacity * node.opacity;
      if (own <= 1 / 255 || node.scaleX === 0 || node.scaleY === 0) continue;
      const m = times(outer, placeOf(node));
      if (node.type === 'group') {
        const within = node.clip
          ? overlap(clip, boundsOf(m, [0, 0, node.width, node.height]))
          : clip;
        if (!emptyBox(within)) visit(node.children, m, within, own);
        continue;
      }
      const ink = inkOf(node);
      if (ink === null) continue;
      const box = overlap(clip, boundsOf(m, ink));
      if (!emptyBox(box)) found.push({ id: node.id ?? node.type, box });
    }
  };
  visit(nodes, [1, 0, 0, 1, 0, 0], view, 1);
  return found;
}

/**
 * The ids of the nodes of `nodes` that show something inside `view`, or inside the card's own
 * frame `width` × `height`.
 */
export function seen(
  nodes: readonly FrameNode[],
  { width, height }: Readonly<{ width: number; height: number }>,
  view: Box = [0, 0, width, height],
): string[] {
  return shownBoxes(nodes, view).map(({ id }) => id);
}
