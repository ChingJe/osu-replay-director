/**
 * Helpers for the tests of what one set's packs draw: the pack of a type, the standard states
 * with settings put over them, and finding a node of a frame by its id.
 */
import { setManifests } from '../src/style-packs/builtin/sets/index.ts';
import type { SetTokens } from '../src/style-packs/builtin/sets/token-types.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { PACK_STATES, frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

/** The state named `name` of the standard states, with `more` set over it. */
export function state(name: string, more: Partial<PackState> = {}): PackState {
  const base = PACK_STATES.find((entry) => entry.name === name)!;
  return {
    ...base,
    ...more,
    values: { ...base.values, ...more.values },
    params: { ...base.params, ...more.params },
  };
}

/** The pack of element `type` of the set, and what it draws in a state (at `time`, if given). */
export function setDrawing(tokens: SetTokens): {
  pack: (type: string) => StylePackManifest;
  draw: (type: string, at?: PackState, time?: number) => FrameNode[];
} {
  const packs = new Map(setManifests(tokens).map((manifest) => [manifest.id, manifest]));
  const pack = (type: string): StylePackManifest => packs.get(`builtin:${type}.${tokens.id}`)!;
  return {
    pack,
    draw: (type, at = state('normal'), time) => frameIn(pack(type), at, tokens.theme, time),
  };
}

/** The node `id` among `nodes` or in the groups under them. */
export function find<T extends FrameNode>(nodes: readonly FrameNode[], id: string): T | undefined {
  for (const node of nodes) {
    if (node.id === id) return node as T;
    const found = node.type === 'group' ? find<T>(node.children, id) : undefined;
    if (found !== undefined) return found;
  }
  return undefined;
}

export const text = (nodes: readonly FrameNode[], id: string): string | undefined =>
  find<TextFrame>(nodes, id)?.text;
