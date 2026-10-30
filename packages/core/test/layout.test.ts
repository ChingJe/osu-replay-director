import { describe, expect, it } from 'vitest';
import { completeLegacy } from '../../../test-support/legacy-layout.ts';
import { firstProblem } from '../src/field-checks.ts';
import { checkVideoLayout } from '../src/layout/check-layout.ts';
import { BUILTIN_ELEMENTS, defaultLayout, placedBuiltin } from '../src/layout/layout.ts';
import type { PlacedElement, VideoLayout } from '../src/layout/layout.ts';
import { layoutFromLegacy, legacyFromLayout } from '../src/layout/legacy-elements.ts';
import type { LegacyElements } from '../src/layout/legacy-elements.ts';
import { resolveLayout } from '../src/layout/resolve-layout.ts';
import {
  REFERENCE_FRAME,
  anchorX,
  referenceScale,
  resolvedAnchor,
  toFrameRect,
} from '../src/layout/resolution.ts';
import { BUILTIN_STYLES } from '../src/styles/builtin-styles.ts';
import { createStyleRegistry } from '../src/styles/registry.ts';
import { ELEMENT_TYPE_INFO } from '../src/styles/element-types.ts';

function custom(overrides: Partial<PlacedElement> = {}): PlacedElement {
  return {
    id: 'custom-1',
    type: 'pp',
    styleId: 'builtin:pp.classic',
    options: { showFc: false },
    rect: { x: 100, y: 100, width: 200, height: 60 },
    anchor: 'auto',
    rotation: 15,
    opacity: 0.5,
    locked: true,
    name: 'Big pp',
    visible: true,
    scenes: ['gameplay', 'results'],
    ...overrides,
  };
}

function layoutWith(...extra: PlacedElement[]): VideoLayout {
  const layout = defaultLayout();
  layout.elements.push(...extra);
  return layout;
}

describe('the reference frame', () => {
  it('scales with the frame height and keeps edges by anchor', () => {
    expect(referenceScale(720)).toBe(2 / 3);
    const left = { x: 24, y: 10, width: 100, height: 50 };
    const middle = { x: 900, y: 10, width: 120, height: 50 };
    const right = { x: 1800, y: 10, width: 100, height: 50 };
    expect([left, middle, right].map((rect) => resolvedAnchor(rect, 'auto'))).toEqual([
      'left',
      'center',
      'right',
    ]);
    // 16:9 frames: every anchor gives the same place, a plain scaling.
    for (const rect of [left, middle, right]) {
      for (const anchor of ['auto', 'left', 'center', 'right'] as const) {
        expect(toFrameRect(rect, 1280, 720, anchor)).toEqual({
          x: rect.x * (720 / 1080),
          y: rect.y * (720 / 1080),
          width: rect.width * (720 / 1080),
          height: rect.height * (720 / 1080),
        });
      }
    }
    // A 4:3 frame of the same height: 480 pixels narrower.
    expect(anchorX(left, 1440, 1)).toBe(24);
    expect(anchorX(right, 1440, 1)).toBe(1800 - 480);
    expect(anchorX(middle, 1440, 1)).toBe(900 - 240);
    expect(anchorX(right, 1440, 1, 'left')).toBe(1800);
    expect(REFERENCE_FRAME).toEqual({ width: 1920, height: 1080 });
  });
});

describe('the built-in elements', () => {
  it('are unique, of styles the registry has, and placed only in the gameplay', () => {
    const ids = BUILTIN_ELEMENTS.map((element) => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const element of BUILTIN_ELEMENTS) {
      expect(BUILTIN_STYLES.get(element.styleId)?.type).toBe(element.type);
      expect(ELEMENT_TYPE_INFO[element.type].scenes).toContain('gameplay');
    }
  });

  it('make a default layout that passes the strict check', () => {
    const layout = defaultLayout();
    expect(firstProblem(() => checkVideoLayout(layout, 'layout', BUILTIN_STYLES))).toBeNull();
    expect(firstProblem(() => checkVideoLayout(layout, 'layout', null))).toBeNull();
    const { layout: resolved, warnings } = resolveLayout(layout, BUILTIN_STYLES);
    expect(warnings).toEqual([]);
    // Every built-in element carries every option of its style.
    expect(resolved).toEqual(layout);
    expect(layout.elements.find((element) => element.id === 'leaderboard')!.options).toEqual({
      rows: 5,
      order: 'pp',
    });
  });
});

describe('checkVideoLayout', () => {
  const strict = (value: unknown) =>
    firstProblem(() => checkVideoLayout(value, 'layout', BUILTIN_STYLES));
  const stored = (value: unknown) => firstProblem(() => checkVideoLayout(value, 'layout', null));

  it('accepts added elements in several scenes', () => {
    expect(strict(layoutWith(custom()))).toBeNull();
  });

  it('rejects duplicate ids, a missing or hidden playfield, and bad fields', () => {
    expect(strict(layoutWith(custom({ id: 'pp' })))).toBe(
      'layout.elements[23].id must be different from the other elements',
    );
    const noPlayfield = defaultLayout();
    noPlayfield.elements.shift();
    expect(strict(noPlayfield)).toBe('layout.elements must be a list with exactly one playfield');
    const hidden = defaultLayout();
    hidden.elements[0]!.visible = false;
    expect(strict(hidden)).toBe('layout.elements[0].visible must be true');
    expect(strict(layoutWith(custom({ rotation: 190 })))).toMatch(/rotation must be a number/);
    expect(strict(layoutWith(custom({ opacity: -0.1 })))).toMatch(/opacity/);
    expect(strict(layoutWith(custom({ scenes: [] })))).toMatch(/at least one scene/);
    expect(strict(layoutWith(custom({ scenes: ['gameplay', 'gameplay'] })))).toMatch(
      /different scenes/,
    );
    expect(
      strict(
        layoutWith(
          custom({
            type: 'stars',
            styleId: 'builtin:stars.classic',
            options: {},
            scenes: ['results'],
          }),
        ),
      ),
    ).toMatch(/scenes\[0\] must be one of gameplay/);
    expect(strict(layoutWith(custom({ name: '' })))).toMatch(/name must be a text/);
    expect(strict(layoutWith(custom({ rect: { x: 0, y: 0, width: 0, height: 1 } })))).toMatch(
      /rect\.width/,
    );
    expect(strict({ ...defaultLayout(), extra: 1 })).toMatch(/^layout must be an object/);
  });

  it('requires known styles and valid options only when resolved', () => {
    const unknown = layoutWith(custom({ styleId: 'builtin:pp.neon', options: { label: 'PP' } }));
    expect(strict(unknown)).toBe('layout.elements[23].styleId must be a style this version has');
    expect(stored(unknown)).toBeNull();
    const badOption = layoutWith(custom({ options: { showFc: 'yes' } }));
    expect(strict(badOption)).toBe(
      'layout.elements[23].options.showFc must be a valid boolean option',
    );
    expect(stored(badOption)).toBeNull();
    // The style must name the element's type, either way.
    const mistyped = layoutWith(custom({ styleId: 'builtin:combo.classic' }));
    expect(stored(mistyped)).toBe('layout.elements[23].styleId must be a style of pp');
  });

  it('caps the number of elements', () => {
    const many = layoutWith(
      ...Array.from({ length: 200 }, (_, i) => custom({ id: `custom-${i}` })),
    );
    expect(stored(many)).toBe('layout.elements must be a list of at most 200 entries');
  });
});

describe('resolveLayout', () => {
  it('falls back to default styles, drops options not used, and leaves out styleless types', () => {
    const layout = layoutWith(
      custom({ id: 'a', styleId: 'builtin:pp.neon', options: { label: 'PP' } }),
      custom({ id: 'b', options: { showFc: 'yes', glow: 1 } }),
      custom({
        id: 'c',
        type: 'video',
        styleId: 'builtin:video.plain',
        options: {},
        scenes: ['gameplay'],
      }),
    );
    // A registry without the video's style: a video element has none to be drawn in.
    const registry = createStyleRegistry(
      BUILTIN_STYLES.styles.filter((style) => style.type !== 'video'),
    );
    const { layout: resolved, warnings } = resolveLayout(layout, registry);
    expect(firstProblem(() => checkVideoLayout(resolved, 'layout', registry))).toBeNull();
    expect(resolved.elements.map((element) => element.id).slice(-2)).toEqual(['a', 'b']);
    expect(resolved.elements.at(-2)).toMatchObject({
      styleId: 'builtin:pp.classic',
      options: { showFc: true },
    });
    expect(resolved.elements.at(-1)!.options).toEqual({ showFc: true });
    expect(warnings).toEqual([
      {
        elementId: 'a',
        style: {
          problem: 'unknown',
          styleId: 'builtin:pp.neon',
          type: 'pp',
          fallback: 'builtin:pp.classic',
        },
        options: [],
        dropped: false,
      },
      {
        elementId: 'b',
        style: null,
        options: [
          { key: 'showFc', problem: 'invalid' },
          { key: 'glow', problem: 'unknown' },
        ],
        dropped: false,
      },
      {
        elementId: 'c',
        style: {
          problem: 'unknown',
          styleId: 'builtin:video.plain',
          type: 'video',
          fallback: null,
        },
        options: [],
        dropped: true,
      },
    ]);
  });
});

describe('version 1 layouts', () => {
  const samples: LegacyElements[] = [
    {},
    {
      keys: { visible: true },
      pp: { visible: true, rect: { x: 24, y: 24, width: 200, height: 60 } },
    },
    Object.fromEntries(
      BUILTIN_ELEMENTS.slice(1).map((element) => [element.id, { visible: false }]),
    ),
    {
      skinScore: { visible: false, rect: { x: 5, y: 5, width: 50, height: 50 } },
      combo: { visible: true, rect: { x: 1, y: 2, width: 3, height: 4 } },
      unknownWidget: { visible: true },
      playfield: { visible: false },
    },
  ];

  it('migrate to layouts the strict check accepts', () => {
    for (const elements of samples) {
      const layout = layoutFromLegacy(elements);
      expect(firstProblem(() => checkVideoLayout(layout, 'layout', BUILTIN_STYLES))).toBeNull();
    }
  });

  it('come back as what the renderer drew of them', () => {
    for (const elements of samples) {
      expect(legacyFromLayout(layoutFromLegacy(elements))).toEqual(completeLegacy(elements));
      expect(completeLegacy(legacyFromLayout(layoutFromLegacy(elements)))).toEqual(
        completeLegacy(elements),
      );
    }
  });

  it('hide in the view what version 1 cannot show', () => {
    const layout = layoutWith(custom());
    layout.elements = layout.elements.filter((element) => element.id !== 'pp');
    const moved = layout.elements.find((element) => element.id === 'leaderboard')!;
    moved.scenes = ['results'];
    const view = legacyFromLayout(layout);
    expect(view.pp).toEqual({ visible: false });
    expect(view.leaderboard).toEqual({ visible: false });
    expect(view['custom-1']).toBeUndefined();
    expect(Object.keys(view)).toEqual(BUILTIN_ELEMENTS.slice(1).map((element) => element.id));
    expect(placedBuiltin(BUILTIN_ELEMENTS[0]!).type).toBe('playfield');
  });
});
