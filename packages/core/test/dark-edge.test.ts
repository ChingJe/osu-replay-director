import { describe, expect, it } from 'vitest';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { withBuiltinTheme } from '../src/index.ts';
import { resolveStoredOptions } from '../src/scenes/stored-options.ts';
import { checkTextBoxes } from '../src/style-folders/frame-text-boxes.ts';
import { strays } from '../src/style-folders/shape-bounds.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import type { FrameNode, PolygonFrame } from '../src/style-packs/run/frame-types.ts';
import { isEdge } from '../src/style-packs/run/theme-outline.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_THEMES, CLASSIC_THEME } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { placed } from './card-fixtures.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import { PACK_STATES, appliesTo, frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

const MANIFESTS = BUILTIN_PACKS.map(({ manifest }) => manifest);
const manifestOf = (name: string) => MANIFESTS.find(({ id }) => id === `builtin:${name}`)!;
const lookOf = (name: string) => name.split(/[.-]/u)[1] as LookId;
const CLIPS = BUILTIN_LAYOUT_PRESETS.flatMap(({ parts, shape }) =>
  savedElementClips(parts.tracks).map((clip) => ({ ...clip, shape })),
);
const STATES = PACK_STATES.filter((state) => state.only === undefined);

const themed = (name: string, text: Partial<ComponentTheme['text']> = {}): ComponentTheme => {
  const theme = BUILTIN_THEMES[themeIdOfLook(lookOf(name))];
  return { ...theme, text: { ...theme.text, ...text } };
};

const frameOf = (
  name: string,
  text: Partial<ComponentTheme['text']> = {},
  state: Partial<PackState> = {},
): FrameNode[] => frameIn(manifestOf(name), { name: 'edge', ...state }, themed(name, text));

const nodesOf = (frame: readonly FrameNode[]) => placed(frame).map(({ node }) => node);
const edgesIn = (frame: readonly FrameNode[]) => nodesOf(frame).filter(isEdge);
const ringsIn = (frame: readonly FrameNode[]) =>
  nodesOf(frame).flatMap((node) =>
    node.type === 'text' && node.outline !== undefined ? [node.outline] : [],
  );

/** What the frame draws but for its edges and the rings of its letters, and where. */
const drawn = (frame: readonly FrameNode[]) =>
  placed(frame).flatMap(({ node, x, y }) => {
    if (isEdge(node) || node.type === 'group') return [];
    const rest = node.type === 'text' ? { ...node, outline: null } : node;
    return [{ ...rest, x, y }];
  });

/** The styles of vertical videos that draw an element as the horizontal look does, with edges. */
const BORROWED = [
  'accuracy.arc',
  'health.hairline',
  'accuracy.hairline',
  'strainGraph.hairline',
  'accuracy.arcade',
  'health.visor',
  'accuracy.visor',
  'strainGraph.visor',
];

/** The horizontal styles that have thin lines on no plate. */
const LINED = {
  hairline: [
    'health',
    'leaderboard',
    'keys',
    'combo',
    'hitError',
    'pp',
    'mods',
    'leaderboard-chase',
    'combo-track',
  ],
  visor: [
    'health',
    'playerInfo',
    'stars',
    'bpm',
    'score',
    'accuracy',
    'leaderboard',
    'keys',
    'combo',
    'hitError',
    'pp',
    'mods',
    'stars-badge',
    'leaderboard-chase',
    'combo-track',
  ],
};
const HORIZONTAL_LINED = Object.entries(LINED).flatMap(([look, types]) =>
  types.map((type) => {
    const [kind, variant] = type.split('-');
    return `${kind}.${look}${variant === undefined ? '' : `-${variant}`}`;
  }),
);
/** The parts of these that were never without a dark edge. */
const ALWAYS = ['health.visor', 'combo.visor-track'];

describe('a dark edge is no option of a style', () => {
  it('is of none', () => {
    const found = MANIFESTS.filter(({ params }) =>
      params?.some(({ key, label }) => key === 'edge' || label === 'Dark edge'),
    );
    expect(found.map(({ id }) => id)).toEqual([]);
  });

  it('is dropped from a clip that kept it, as any option the style does not have', () => {
    for (const name of ['accuracy.visor', 'accuracy.visor-vertical', 'results.arc-vertical']) {
      const style = BUILTIN_STYLES.get(`builtin:${name}`)!;
      const { values, issues } = resolveStoredOptions(style, { edge: true });
      expect(Object.hasOwn(values, 'edge'), name).toBe(false);
      expect(issues, name).toEqual([{ key: 'edge', problem: 'unknown' }]);
      expect(values, name).toEqual(resolveStoredOptions(style, {}).values);
    }
  });
});

describe('the styles of vertical videos that draw as the horizontal ones do', () => {
  it('stand where the vertical layout presets had the horizontal ones', () => {
    for (const name of BORROWED) {
      const clips = (id: string) => CLIPS.filter(({ styleId }) => styleId === `builtin:${id}`);
      expect(clips(`${name}-vertical`).map(({ shape }) => shape)).toEqual(['vertical']);
      expect(clips(name).map(({ shape }) => shape ?? 'horizontal')).toEqual(['horizontal']);
    }
  });

  it.each(BORROWED)('of %s draw its edges without a width, and none at 0', (name) => {
    const edges = (frame: FrameNode[]) => edgesIn(frame).length + ringsIn(frame).length;
    for (const state of STATES) {
      expect(edges(frameOf(`${name}-vertical`, { outline: 0 }, state)), state.name).toBe(0);
    }
    const upright = edges(frameOf(`${name}-vertical`));
    // With the words the vertical style leaves out at first left out of this one too.
    const flags = (manifestOf(`${name}-vertical`).params ?? []).filter((p) => p.kind === 'boolean');
    const params = Object.fromEntries(flags.map((p) => [p.key, p.default as boolean]));
    expect(upright).toBeGreaterThan(edges(frameOf(name, {}, { params })));
  });

  it.each([...BORROWED, 'hitError.hairline', 'hitError.visor'])(
    'of %s keep the edge inside the box, wherever the play is',
    (name) => {
      const { box } = manifestOf(`${name}-vertical`);
      for (const state of STATES)
        for (const outline of [undefined, 0.06]) {
          const text = outline === undefined ? {} : { outline };
          const frame = frameOf(`${name}-vertical`, text, state);
          expect(strays(box, frame), state.name).toEqual([]);
        }
    },
  );

  it('stand by default over the play or at the bottom, where a new element of one goes', () => {
    const places = {
      health: { x: 40, y: 330 },
      accuracy: { x: 200, y: 1534 },
      strainGraph: { x: 72, y: 1650 },
    };
    for (const name of BORROWED) {
      const type = name.split('.')[0] as keyof typeof places;
      expect(manifestOf(`${name}-vertical`).place, name).toEqual(places[type]);
    }
  });

  it('keeps the texts with their edge clear of the sides and of the bottom of a phone', () => {
    const seen: string[] = [];
    for (const { styleId, shape, transform, options } of CLIPS) {
      if (shape !== 'vertical' || !/:(accuracy|hitError)\./u.test(styleId)) continue;
      const name = styleId.replace('builtin:', '');
      const { box, place } = manifestOf(name);
      const { x, y, height } = transform.rect ?? { ...place!, height: box.height };
      const scale = height / box.height;
      const frame = frameOf(
        name,
        {},
        {
          params: options.label === false ? { label: false } : {},
        },
      );
      const rings = ringsIn(frame);
      if (rings.length === 0) continue;
      seen.push(name);
      const most = Math.max(...rings.map(({ width }) => width));
      for (const text of checkTextBoxes(frame, box).texts) {
        expect(x + (text.x0 - most) * scale, name).toBeGreaterThanOrEqual(72);
        expect(x + (text.x1 + most) * scale, name).toBeLessThanOrEqual(880);
        expect(y + (text.y0 - most) * scale, name).toBeGreaterThanOrEqual(230);
        expect(y + (text.y1 + most) * scale, name).toBeLessThanOrEqual(1590);
      }
    }
    expect(seen.sort()).toEqual([
      'accuracy.arc-vertical',
      'accuracy.arcade-vertical',
      'accuracy.hairline-vertical',
      'accuracy.visor-vertical',
      'hitError.hairline-vertical',
      'hitError.visor-vertical',
    ]);
  });

  it('are light round a dark ink of Hairline', () => {
    const colours = (ink: string) =>
      new Set(
        ringsIn(
          frameOf('hitError.hairline-vertical', {}, { params: { ink: colourOfHex(ink) } }),
        ).map(({ colour }) => colour.r),
      );
    expect(colours('#f2efe8')).toEqual(new Set([0]));
    expect(colours('#101418')).toEqual(new Set([255]));
  });
});

describe('the edges under the thin lines of the horizontal styles', () => {
  it('come with a width in the HUD of Hairline and Visor wherever lines have no plate', () => {
    const gaining = MANIFESTS.filter(
      ({ id, orientation, type }) =>
        orientation === undefined &&
        /\.(hairline|visor)\b/u.test(id) &&
        // A style for two plays draws its own edges, at every width.
        !/-pair$|^builtin:comparison\./u.test(id) &&
        type !== 'thumbnail',
    )
      .filter((manifest) => {
        const name = manifest.id.replace('builtin:', '');
        return STATES.filter((state) => appliesTo(manifest, state)).some(
          (state) => edgesIn(frameOf(name, { outline: 0.06 }, state)).length > 0,
        );
      })
      .map(({ id }) => id.replace('builtin:', ''));
    expect(gaining.sort()).toEqual([...HORIZONTAL_LINED].sort());
  });

  it.each(HORIZONTAL_LINED)('of %s are not there at Auto nor at 0, and move nothing', (name) => {
    for (const state of STATES.filter((each) => appliesTo(manifestOf(name), each))) {
      const [auto, none, wide] = [{}, { outline: 0 }, { outline: 0.06 }].map((text) =>
        frameOf(name, text, state),
      );
      if (!ALWAYS.includes(name)) expect(edgesIn(auto!), state.name).toEqual([]);
      expect(edgesIn(none!), state.name).toEqual([]);
      expect(drawn(wide!), state.name).toEqual(drawn(auto!));
      expect(drawn(none!), state.name).toEqual(drawn(auto!));
    }
  });

  it('are as faint as the line they are under', () => {
    const nodes = nodesOf(frameOf('leaderboard.visor', { outline: 0.06 }));
    const opacityOf = (id: string) => {
      // A bar is filled, a bracket is stroked.
      const node = nodes.find((each) => each.id === id && each.type !== 'group') as PolygonFrame;
      const paint = (node.fill ?? node.stroke!.colour) as Colour;
      return paint.a * node.opacity;
    };
    expect(opacityOf('rule')).toBeLessThan(0.2);
    expect(opacityOf('rule-edge')).toBeCloseTo(opacityOf('rule'));
    expect(opacityOf('live-frame-tl')).toBe(1);
    expect(opacityOf('live-frame-tl-edge')).toBe(1);
  });

  it('are none in a graph, which only its letters follow', () => {
    const graphs = MANIFESTS.filter(
      ({ id, orientation, type }) =>
        orientation === undefined && (type === 'strainGraph' || id.endsWith('-histogram')),
    );
    expect(graphs.filter(({ type }) => type === 'hitError').length).toBeGreaterThan(5);
    expect(graphs.filter(({ type }) => type === 'strainGraph').length).toBeGreaterThan(5);
    for (const manifest of graphs) {
      const name = manifest.id.replace('builtin:', '');
      const look =
        lookOf(name) in BUILTIN_THEMES
          ? BUILTIN_THEMES[themeIdOfLook(lookOf(name))]
          : CLASSIC_THEME;
      for (const state of STATES.filter((each) => appliesTo(manifest, each))) {
        const at = (outline: number | undefined) =>
          frameIn(manifest, state, {
            ...look,
            text: { ...look.text, ...(outline === undefined ? {} : { outline }) },
          });
        for (const outline of [0, 0.06]) {
          expect(drawn(at(outline)), `${name} ${state.name}`).toEqual(drawn(at(undefined)));
          expect(edgesIn(at(outline)), `${name} ${state.name}`).toEqual([]);
        }
      }
    }
  });

  it('are round the chips of Hairline’s rank chase as round its rows', () => {
    // The chips stand on a board that follows the play, which only its own states draw.
    const name = 'leaderboard.hairline-chase';
    const ids = PACK_STATES.filter((state) => appliesTo(manifestOf(name), state)).flatMap((state) =>
      edgesIn(frameOf(name, { outline: 0.06 }, state)).map(({ id }) => String(id)),
    );
    for (const part of ['chip-rule', 'chip-arrow'])
      expect(
        ids.some((id) => id.startsWith(part)),
        part,
      ).toBe(true);
  });

  it('are of the width the style wrote at any width', () => {
    const sizes = (outline: number) =>
      edgesIn(frameOf('hitError.visor', { outline })).map(({ width, height }) => [width, height]);
    expect(sizes(0.01)).toEqual(sizes(0.12));
  });

  it('are of the one clip whose width is set', () => {
    const health = (id: string, at: number) =>
      element(id, 'health', at, 3000, {
        styleId: 'builtin:health.visor-vertical',
        theme: withBuiltinTheme('visor'),
      });
    const start = timeline({
      video: [videoTrack('clips', [health('a', 0), health('b', 4000)])],
    });
    const { timeline: next } = ok(start, {
      op: 'setThemeItem',
      clips: ['a'],
      item: 'textOutline',
      value: 0,
    });
    const edges = (id: string) => {
      const { theme } = clipOf(next, id) as ElementClip;
      return edgesIn(frameIn(manifestOf('health.visor-vertical'), { name: 'edge' }, theme)).length;
    };
    expect(edges('a')).toBe(0);
    expect(edges('b')).toBeGreaterThan(0);
    expect(clipOf(next, 'b')).toEqual(clipOf(start, 'b'));
  });
});
