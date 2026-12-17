/**
 * Helpers for the tests of what one set's packs draw: the pack of a type, the standard states
 * with settings put over them, and finding a node of a frame by its id.
 */
import { setManifests } from '../src/style-packs/builtin/sets/index.ts';
import type { SetTokens } from '../src/style-packs/builtin/sets/token-types.ts';
import type { FrameNode, GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { PACK_STATES, frameIn, longBoard } from './set-pack-states.ts';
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
    draw: (type, at = state('normal'), time) =>
      unfitted(frameIn(pack(type), at, tokens.theme, time)),
  };
}

/**
 * What a pack that fills its box draws inside the group that scales it to the box's height
 * (`fit`): the tests look at the pack's own frame, and check the scale where it matters.
 */
function unfitted(nodes: FrameNode[]): FrameNode[] {
  const [only] = nodes;
  return nodes.length === 1 && only!.type === 'group' && only!.id === 'fit'
    ? [...only!.children]
    : nodes;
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

/** Where the left edge of the node `id` is, adding the places of the groups it is in. */
export function leftOf(nodes: readonly FrameNode[], id: string, offset = 0): number | undefined {
  for (const node of nodes) {
    if (node.id === id) return offset + node.x;
    const found = node.type === 'group' ? leftOf(node.children, id, offset + node.x) : undefined;
    if (found !== undefined) return found;
  }
  return undefined;
}

export const text = (nodes: readonly FrameNode[], id: string): string | undefined =>
  find<TextFrame>(nodes, id)?.text;

/** Before every time: the first place of a state's places. */
export const START = Number.NEGATIVE_INFINITY;

/** The time of the standard states: the swaps of the places of the tests are timed from it. */
export const TIME = 10_000;

/** A leaderboard that follows: `count` scores, the play after `place`, `more` over the state's own. */
export function following(
  count: number,
  place: number,
  more: Partial<PackState> = {},
  known = true,
): PackState {
  return state('normal', {
    values: { 'leaderboard.rows': longBoard(count, place, known) },
    places: [[START, place, known]],
    ...more,
    params: { listMode: 'follow', ...more.params },
  });
}

/** The groups of the rows of a window, from the top down. */
export function windowRows(nodes: readonly FrameNode[]): GroupFrame[] {
  return (find<GroupFrame>(nodes, 'rows-follow')?.children ?? []) as GroupFrame[];
}

/** The names the rows of a window show, in lower case, from the top down. */
export const windowNames = (rows: readonly GroupFrame[]): string[] =>
  rows.map((row) => (find<TextFrame>(row.children, 'name-follow')?.text ?? '').toLowerCase());
