/**
 * What the tests of the built-in cards share: the sample play with and without the osu! API, the
 * frame of a card pack at a moment of its own time, and where the nodes of a frame are.
 */
import { LEGACY_SAMPLE_SCENE_DATA as SAMPLE_SCENE_DATA } from '../../../test-support/legacy-scene-data.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { sceneValues } from '../src/style-pack/run/scene-values.ts';
import { themeColour, themeValues } from '../src/style-pack/run/theme-values.ts';
import type { FrameNode } from '../src/style-pack/run/frame-types.ts';
import type { Value } from '../src/style-pack/run/values.ts';
import type { StylePackManifest } from '../src/style-pack/types.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

export const ONLINE = SAMPLE_SCENE_DATA;
/** The sample play without the osu! API. */
export const OFFLINE: SceneData = {
  ...SAMPLE_SCENE_DATA,
  player: { ...SAMPLE_SCENE_DATA.player, online: null },
  beatmap: { ...SAMPLE_SCENE_DATA.beatmap, online: null },
  online: null,
};

/** The frame of a card pack at `time` ms of its own time, for a play and a theme. */
export function cardFrame(
  manifest: StylePackManifest,
  data: SceneData,
  options: Record<string, boolean | string>,
  time: number,
  theme: Readonly<ComponentTheme> = CLASSIC_THEME,
): FrameNode[] {
  const values = sceneValues(data);
  values.set('scene.time', time);
  values.set('scene.length', manifest.scene!.natural);
  const params: Record<string, Value> = {};
  for (const param of manifest.params ?? []) {
    const given = options[param.key] ?? param.default;
    params[param.key] = param.kind === 'colour' ? themeColour(theme.accent) : (given as Value);
  }
  return frameOf(manifest, {
    values: Object.fromEntries(values),
    params,
    theme: Object.fromEntries(themeValues(theme)),
    time,
    box: { width: 1920, height: 1080 },
  });
}

/** A node and where its parents put it: the box in the frame's pixels. */
export interface Placed {
  readonly node: FrameNode;
  readonly x: number;
  readonly y: number;
}

/** Every node of a frame with its place in the frame, in drawing order. */
export function placed(nodes: readonly FrameNode[], dx = 0, dy = 0): Placed[] {
  return nodes.flatMap((node): Placed[] => {
    const here = { node, x: dx + node.x, y: dy + node.y };
    return [here, ...(node.type === 'group' ? placed(node.children, here.x, here.y) : [])];
  });
}

export const byId = (nodes: readonly FrameNode[], id: string): Placed | undefined =>
  placed(nodes).find((entry) => entry.node.id === id);

export const box = (entry: Placed | undefined) =>
  entry === undefined
    ? null
    : { x: entry.x, y: entry.y, width: entry.node.width, height: entry.node.height };
