/** What a vertical style leaves when a part of it is turned off: no plate and no room for it. */
import { describe, expect, it } from 'vitest';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { shapeBounds } from '../src/style-folders/shape-bounds.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { LayoutRect } from '../src/styles/reference-frame.ts';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { ONLINE, byId, cardFrame } from './card-fixtures.ts';
import { frameIn } from './set-pack-states.ts';
import { VERTICAL_LOOKS as LOOKS } from './vertical-fixtures.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

type Look = (typeof LOOKS)[number];

interface Part {
  readonly element: string;
  readonly off: readonly string[];
  /** The nodes that go, in every look and in some. */
  readonly gone: readonly string[];
  readonly goneIn?: Partial<Record<Look, readonly string[]>>;
  /** The node that takes the room, and the looks it stays where it is in, being held at the other side. */
  readonly moves?: string;
  readonly staysIn?: readonly Look[];
}

const PARTS: readonly Part[] = [
  {
    element: 'mapInfo',
    off: ['stars'],
    gone: ['star', 'stars'],
    goneIn: { block: ['stars-block'], arcade: ['stars-slab'], riso: ['rating-paper'] },
    moves: 'difficulty',
    staysIn: ['block', 'hairline'],
  },
  {
    element: 'mapInfo',
    off: ['difficulty'],
    gone: ['difficulty'],
    goneIn: { block: ['difficulty-block'], arcade: ['difficulty-slab'] },
  },
  {
    element: 'mapInfo',
    off: ['stars', 'difficulty'],
    gone: ['stars', 'difficulty'],
    goneIn: { facet: ['line-plate', 'line-plate-edge'] },
  },
  {
    element: 'playerInfo',
    off: ['avatar'],
    gone: ['stand-in', 'initial'],
    goneIn: {
      block: ['picture-frame', 'picture-bar'],
      arcade: ['picture-ring'],
      riso: ['frame', 'frame-ink'],
      visor: ['picture-brackets-tl'],
      facet: ['frame', 'frame-edge'],
    },
    moves: 'name',
    staysIn: ['arc', 'block', 'arcade', 'facet'],
  },
  {
    element: 'playerInfo',
    off: ['name'],
    gone: ['name'],
    goneIn: {
      block: ['name-block'],
      arcade: ['name-slab'],
      riso: ['name-chip-paper', 'name-chip-ink'],
      facet: ['name-plate'],
    },
  },
  {
    element: 'playerInfo',
    off: ['showMods'],
    gone: ['mod-acronym'],
    goneIn: {
      arc: ['mod-plate'],
      block: ['mod-plate'],
      hairline: ['mod-edge', 'mod-line'],
      arcade: ['mod-plate'],
      riso: ['mod-plate'],
      visor: ['mod-frame-tl'],
      facet: ['mod-plate'],
    },
  },
  {
    element: 'playerInfo',
    off: ['ranks'],
    gone: ['globe-ring', 'global-number'],
    goneIn: { block: ['rank-fill'], hairline: ['globe-edge'], arcade: ['rank-slab'] },
  },
  {
    element: 'playerInfo',
    off: ['showMods', 'ranks'],
    gone: ['mod-acronym', 'global-number'],
    goneIn: { riso: ['line-chip-paper', 'line-chip-ink'], facet: ['line-plate'] },
  },
  ...[
    ['combo', 'max'],
    ['pp', 'fc'],
  ].map(([element, option]) => ({
    element: element!,
    off: [option!],
    gone: ['second-value'],
    goneIn: {
      block: ['second-block'],
      riso: ['stub-plate', 'stub-hole'],
      facet: [element === 'pp' ? 'stone-foot' : 'foot'],
    },
    moves: 'value',
  })),
  { element: 'beatmapCard', off: ['showMods'], gone: ['mod-chips-text'] },
  { element: 'results', off: ['showMods'], gone: ['result-mods-text'] },
  {
    element: 'results',
    off: ['credit'],
    gone: ['credit'],
    goneIn: { block: ['credit-plate'], facet: ['credit-plate'] },
  },
];

const packOf = (id: string): StylePackManifest =>
  BUILTIN_PACKS.find(({ manifest }) => manifest.id === id)!.manifest;

function frameOf(id: string, look: LookId, params: Record<string, boolean>): FrameNode[] {
  const manifest = packOf(id);
  const theme = BUILTIN_THEMES[themeIdOfLook(look)];
  return manifest.scene === undefined
    ? frameIn(manifest, { name: 'parts', params }, theme)
    : cardFrame(manifest, ONLINE, params, manifest.scene.natural, theme);
}

describe.each(LOOKS)('the vertical styles of %s', (look) => {
  it.each(PARTS.map((part) => [part.element, part.off.join(' and '), part] as const))(
    'leave nothing of the part of the %s that is off: %s',
    (element, _, { off, gone, goneIn, moves, staysIn = [] }) => {
      const id = `builtin:${element}.${look}-vertical`;
      const before = frameOf(id, look, {});
      const after = frameOf(id, look, Object.fromEntries(off.map((key) => [key, false])));
      for (const part of [...gone, ...(goneIn?.[look] ?? [])]) {
        expect(byId(before, part), part).toBeDefined();
        expect(byId(after, part), part).toBeUndefined();
      }
      if (moves === undefined) return;
      const [was, is] = [before, after].map((nodes) => byId(nodes, moves)!);
      const moved = Math.hypot(is!.x - was!.x, is!.y - was!.y);
      if (staysIn.includes(look)) expect(moved).toBe(0);
      else expect(moved).toBeGreaterThanOrEqual(10);
    },
  );
});

// The bar of Arc is a curve that runs under the picture, inside the bounds these shapes have.
describe.each(LOOKS.filter((look) => look !== 'arc'))('the health bar of %s', (look) => {
  it('is clear of the song and the player on the layout preset', () => {
    const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === `builtin:${look}-vertical`)!;
    const clips = savedElementClips(preset.parts.tracks);
    const boundsOf = (type: string): (LayoutRect & { id: string })[] => {
      const { styleId, options, transform } = clips.find((clip) => clip.type === type)!;
      const manifest = packOf(styleId);
      const at = transform.rect ?? { ...manifest.place!, ...manifest.box };
      const scale = at.width / manifest.box.width;
      const nodes = frameIn(
        manifest,
        { name: 'health', params: options },
        BUILTIN_THEMES[themeIdOfLook(look)],
      );
      return shapeBounds(nodes).map(({ id, x0, y0, x1, y1 }) => ({
        id: `${type} ${id}`,
        x: at.x + x0 * scale,
        y: at.y + y0 * scale,
        width: (x1 - x0) * scale,
        height: (y1 - y0) * scale,
      }));
    };
    const [bar, ...others] = ['health', 'mapInfo', 'playerInfo'].map(boundsOf);
    expect(bar).not.toEqual([]);
    const over = bar!.flatMap((a) =>
      others
        .flat()
        .filter(
          (b) =>
            a.x < b.x + b.width - 1 &&
            b.x < a.x + a.width - 1 &&
            a.y < b.y + b.height - 1 &&
            b.y < a.y + a.height - 1,
        )
        .map((b) => `${a.id} over ${b.id}`),
    );
    expect(over).toEqual([]);
  });
});
