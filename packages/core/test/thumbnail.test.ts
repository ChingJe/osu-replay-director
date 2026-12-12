import { describe, expect, it } from 'vitest';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { firstProblem } from '../src/field-checks.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  checkThumbnailDesign,
  keptThumbnailDesign,
  thumbnailAssetTypes,
} from '../src/thumbnail/check-design.ts';
import { THUMBNAIL_LIMITS } from '../src/thumbnail/design.ts';
import type { ImageElement, TextElement, ThumbnailDesign } from '../src/thumbnail/design.ts';
import { fitElement, normalRotation } from '../src/thumbnail/ranges.ts';
import {
  applyStyle,
  newElement,
  newElementId,
  newThumbnailDesign,
  resetElement,
  resolveThumbnailStyle,
  withoutPlayValues,
} from '../src/edit/thumbnail-edit.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import { registryWithPacks } from '../src/styles/registry.ts';

const check = (value: unknown, registry = BUILTIN_STYLES): string | null =>
  firstProblem(() => checkThumbnailDesign(value, 'thumb', registry));

/** A design with one layer of each kind: text, rectangle, picture, badge, mods (user-1 to user-5). */
function sample(): ThumbnailDesign {
  const design = newThumbnailDesign();
  for (const type of ['text', 'rect', 'image', 'badge', 'mods'] as const) {
    design.layers.push(newElement(type, newElementId(design), type));
  }
  return design;
}

function edited(edit: (design: ThumbnailDesign & Record<string, unknown>) => void): unknown {
  const design = sample() as ThumbnailDesign & Record<string, unknown>;
  edit(design);
  return design;
}

describe('a new design', () => {
  it('is in the Arc style with its options at their defaults but the mods row, and has no layers', () => {
    const design = newThumbnailDesign();
    expect(design.styleId).toBe('builtin:thumbnail.arc');
    // A new thumbnail writes 72 for the height of the mods row; the default (52) is what a
    // thumbnail that stores none is drawn with, and what Reset options gives.
    const defaults = defaultOptions(BUILTIN_STYLES.get(design.styleId)!.options);
    expect(defaults.modsSize).toBe(52);
    expect(design.options).toEqual({ ...defaults, modsSize: 72 });
    expect(design).toMatchObject({ styleHidden: false, layers: [], fields: {} });
    expect(check(design)).toBeNull();
    // New each time: editing one does not change the next.
    design.layers.push(newElement('text', 'user-1', 'Text'));
    expect(newThumbnailDesign().layers).toEqual([]);
  });
});

describe('a design saved before Mods size and the skin of mod icons', () => {
  /** What v0.1.0 stored: the options of a style with no `modsSize`, and no `skinId`. */
  function old(): Record<string, unknown> {
    const { modsSize: _size, ...options } = newThumbnailDesign().options;
    return { ...JSON.parse(JSON.stringify(newThumbnailDesign())), options };
  }

  it('passes the check and is kept as it is, with neither of the two written into it', () => {
    const saved = old();
    expect(check(saved)).toBeNull();
    const kept = keptThumbnailDesign(saved, CLASSIC_THEME)!;
    expect(kept.dropped).toBe(0);
    expect(kept.design).toEqual(saved);
    expect(Object.hasOwn(kept.design.options, 'modsSize')).toBe(false);
    expect(Object.hasOwn(kept.design, 'skinId')).toBe(false);
  });

  it('is drawn with the mods row 52 high: the option it resolves to is the default', () => {
    const { design } = resolveThumbnailStyle(old() as unknown as ThumbnailDesign, BUILTIN_STYLES);
    expect(design.options.modsSize).toBe(52);
  });

  it('takes the skin of mod icons that is a library id and refuses one that is not', () => {
    expect(check({ ...old(), skinId: 'imported:mine' })).toBeNull();
    expect(check({ ...old(), skinId: 'not a library id' })).not.toBeNull();
  });
});

describe('editing a design', () => {
  it('keeps the layers and the typed values when the style is changed, and resets its options', () => {
    const design = sample();
    design.fields = { player: { kind: 'manual', value: 'Someone' } };
    design.styleHidden = true;
    const applied = applyStyle(design, 'builtin:thumbnail.other', { dim: 50 });
    expect(applied).toMatchObject({
      styleId: 'builtin:thumbnail.other',
      options: { dim: 50 },
      layers: design.layers,
      fields: design.fields,
    });
    // A copy: it shares nothing with the design it came from.
    applied.layers[0]!.name = 'changed';
    expect(design.layers[0]!.name).toBe('text');
  });

  it('numbers added layers after the highest one', () => {
    const design = newThumbnailDesign();
    expect(newElementId(design)).toBe('user-1');
    design.layers.push(newElement('rect', 'user-7', 'Box'));
    expect(newElementId(design)).toBe('user-8');
    for (const type of ['text', 'image', 'rect', 'badge', 'mods'] as const) {
      design.layers.push(newElement(type, newElementId(design), type));
    }
    expect(check(design)).toBeNull();
  });

  it('resets a layer to the defaults of its kind, in its place with its picture and text', () => {
    const picture: ImageElement = {
      ...(newElement('image', 'user-1', 'Logo') as ImageElement),
      x: 5,
      border: 9,
      source: { sha256: 'a'.repeat(64), type: 'png', name: 'logo.png' },
    };
    const reset = resetElement(picture) as ImageElement;
    expect(reset.x).toBe(5);
    expect(reset.border).toBe(0);
    expect(reset.source).toEqual(picture.source);
    const text = {
      ...(newElement('text', 'user-2', 'Words') as TextElement),
      text: 'Mine',
      rotation: 30,
    };
    expect(resetElement(text)).toMatchObject({ text: 'Mine', rotation: 0 });
  });
});

describe('a design as a layout preset keeps it', () => {
  it('has the style, options and layers, and none of the values typed for one play', () => {
    const design = sample();
    design.fields = {
      rank: { kind: 'manual', value: '3' },
      misses: { kind: 'manual', value: '2' },
      status: { kind: 'manual', value: 'FC' },
      caption: { kind: 'manual', value: 'my play' },
      player: { kind: 'source' },
    };
    const kept = withoutPlayValues(design);
    expect(kept.fields).toEqual({});
    expect({ ...kept, fields: {} }).toEqual({ ...design, fields: {} });
    // The design itself keeps its values, and the copy is its own.
    expect(Object.keys(design.fields)).toHaveLength(5);
    kept.layers.pop();
    expect(design.layers).toHaveLength(5);
  });
});

describe('resolving the style of a design', () => {
  const registry = BUILTIN_STYLES;

  it('completes the options of a style the registry has, dropping what it does not have', () => {
    const design = {
      ...newThumbnailDesign(),
      options: { accent: '#ff0000', gone: true, blur: 'x' },
    };
    const { design: resolved, warning } = resolveThumbnailStyle(design, registry);
    expect(warning).toBeNull();
    expect(resolved.options).toEqual({
      ...defaultOptions(registry.get(design.styleId)!.options),
      accent: '#ff0000',
    });
  });

  it('falls back to the default style, with its options, for a style that is not there', () => {
    const design = { ...sample(), styleId: 'someone:thumbnail.nice', options: { dim: 55 } };
    const { design: resolved, warning } = resolveThumbnailStyle(design, registry);
    expect(warning).toMatchObject({ problem: 'unknown', styleId: 'someone:thumbnail.nice' });
    expect(resolved.styleId).toBe('builtin:thumbnail.arc');
    expect(resolved.options).toEqual(defaultOptions(registry.get(resolved.styleId)!.options));
    expect(resolved.layers).toEqual(design.layers);
    // A style of another type is no thumbnail style either.
    expect(
      resolveThumbnailStyle({ ...design, styleId: 'builtin:pp.classic' }, registry).warning,
    ).toMatchObject({
      problem: 'wrongType',
    });
  });

  it('does not change the design it is given', () => {
    const design = sample();
    const before = structuredClone(design);
    resolveThumbnailStyle({ ...design, styleId: 'someone:thumbnail.nice' }, registry);
    expect(design).toEqual(before);
  });

  it('knows a registry with a pack that has the style', () => {
    const pack = {
      ...registry.get('builtin:thumbnail.arc')!,
      id: 'someone:thumbnail.nice',
      name: 'Nice',
    };
    const withPack = registryWithPacks(registry, [pack]);
    expect(
      resolveThumbnailStyle({ ...newThumbnailDesign(), styleId: pack.id }, withPack).warning,
    ).toBeNull();
  });
});

describe('checkThumbnailDesign', () => {
  it('accepts designs with manual values and pictures of the asset folder', () => {
    const design = sample();
    design.fields = { pp: { kind: 'manual', value: '727' }, acc: { kind: 'source' } };
    (design.layers[2] as ImageElement).source = {
      sha256: 'c'.repeat(64),
      type: 'jpeg',
      name: 'me.jpg',
    };
    expect(check(design)).toBeNull();
    expect(thumbnailAssetTypes(design)).toEqual(new Map([['c'.repeat(64), ['jpeg']]]));
  });

  it('takes a style of a pack that is not installed here, whatever its options', () => {
    const design = { ...sample(), styleId: 'someone:thumbnail.nice', options: { anything: 1 } };
    expect(check(design)).toBeNull();
  });

  it('refuses anything else, by the path of the first wrong field', () => {
    const text = (d: ThumbnailDesign) => d.layers[0] as TextElement;
    const cases: [string, unknown][] = [
      ['thumb must be an object', null],
      ['thumb must be an object with the fields', edited((d) => (d.extra = 1))],
      ['thumb.styleId must be a style id', edited((d) => (d.styleId = '../x'))],
      [
        'thumb.styleId must be a style of a thumbnail',
        edited((d) => (d.styleId = 'builtin:pp.classic')),
      ],
      ['thumb.options must be an object of at most', edited((d) => (d.options = [] as never))],
      [
        'thumb.options.accent must be a valid colour option',
        edited((d) => (d.options = { accent: 'red' })),
      ],
      [
        'thumb.options.blur must be a number, true, false or a text',
        edited((d) => (d.options = { blur: [1] as never })),
      ],
      [
        'thumb.styleHidden must be true or false',
        edited((d) => Object.assign(d, { styleHidden: 1 })),
      ],
      [
        'thumb.layers must be a list of at most 100',
        edited((d) => {
          for (let i = 10; i < 110; i++) d.layers.push(newElement('rect', `user-${i}`, 'Box'));
        }),
      ],
      [
        'thumb.layers[1].id must be an id no other layer has',
        edited((d) => (d.layers[1]!.id = 'user-1')),
      ],
      [
        'thumb.layers[1].id must be an id of user- and a number',
        edited((d) => (d.layers[1]!.id = 'title')),
      ],
      [
        'thumb.layers[1].id must be an id of user- and a number',
        edited((d) => (d.layers[1]!.id = 'Bad Id')),
      ],
      [
        'thumb.layers[1].type must be one of',
        edited((d) => Object.assign(d.layers[1]!, { type: 'bg' })),
      ],
      [
        'thumb.layers[1].type must be one of',
        edited((d) => Object.assign(d.layers[1]!, { type: 'video' })),
      ],
      [
        'thumb.layers[1] must be an object with the fields',
        edited((d) => Object.assign(d.layers[1]!, { onclick: 'x' })),
      ],
      ['thumb.layers[1].x must be a number', edited((d) => (d.layers[1]!.x = Number.NaN))],
      ['thumb.layers[1].w must be a number', edited((d) => (d.layers[1]!.w = Infinity))],
      ['thumb.layers[1].h must be a number from 0', edited((d) => (d.layers[1]!.h = -1))],
      [
        'thumb.layers[1].name must be a text of 1 to 80',
        edited((d) => (d.layers[1]!.name = 'x'.repeat(81))),
      ],
      [
        'thumb.layers[1].hidden must be true or false',
        edited((d) => Object.assign(d.layers[1]!, { hidden: 0 })),
      ],
      [
        'thumb.layers[1].alpha must be a number from 0 to 1',
        edited((d) => Object.assign(d.layers[1]!, { alpha: 1.5 })),
      ],
      [
        'thumb.layers[0].text must be a text of 0 to 2000',
        edited((d) => (text(d).text = 'x'.repeat(2001))),
      ],
      [
        'thumb.layers[0].style.fill.colour must be accent or a colour',
        edited((d) => (text(d).style.fill = { kind: 'solid', colour: '#FFFFFF' })),
      ],
      [
        'thumb.layers[0].style.glowColour must be accent or a colour',
        edited((d) => Object.assign(text(d).style, { glowColour: 'red' })),
      ],
      [
        'thumb.layers[0].style.fill.kind must be one of solid, gradient',
        edited((d) => Object.assign(text(d).style, { fill: { kind: 'image', colour: '#ffffff' } })),
      ],
      [
        'thumb.layers[0].style.font must be one of sans, condensed, rounded',
        edited((d) => Object.assign(text(d).style, { font: 'Comic Sans' })),
      ],
      [
        'thumb.layers[0].style.weight must be one of',
        edited((d) => Object.assign(text(d).style, { weight: 1000 })),
      ],
      [
        'thumb.layers[0].style.size must be a number from 4 to 400',
        edited((d) => (text(d).style.size = 1e9)),
      ],
      [
        'thumb.layers[2].source must be an object',
        edited((d) => Object.assign(d.layers[2]!, { source: 'https://example.com/a.png' })),
      ],
      [
        'thumb.layers[2].source.sha256 must be a SHA-256',
        edited((d) =>
          Object.assign(d.layers[2]!, { source: { sha256: '../x', type: 'png', name: 'a' } }),
        ),
      ],
      [
        'thumb.layers[2].source.type must be one of png, jpeg, webp',
        edited((d) =>
          Object.assign(d.layers[2]!, {
            source: { sha256: 'a'.repeat(64), type: 'gif', name: 'a' },
          }),
        ),
      ],
      [
        'thumb.fields must be keyed by thumbnail tokens',
        edited((d) => Object.assign(d.fields, { nope: { kind: 'source' } })),
      ],
      [
        'thumb.fields.player.value must be a text of 0 to 500',
        edited((d) => (d.fields.player = { kind: 'manual', value: 'x'.repeat(501) })),
      ],
      [
        'thumb.fields.player.kind must be one of source, manual',
        edited((d) => Object.assign(d.fields, { player: { kind: 'api' } })),
      ],
      [
        'thumb.fields.player must be an object with the fields kind',
        edited((d) => Object.assign(d.fields, { player: { kind: 'source', value: 'x' } })),
      ],
    ];
    for (const [message, value] of cases) expect(check(value), message).toContain(message);
  });

  it('refuses a key named after the prototype, and class instances', () => {
    const json = JSON.stringify(newThumbnailDesign()).replace(
      '"fields":{}',
      '"fields":{"__proto__":{"kind":"source"}}',
    );
    expect(check(JSON.parse(json))).toContain('thumb.fields must be keyed by thumbnail tokens');
    expect(check(Object.assign(new (class {})(), newThumbnailDesign()))).toBe(
      'thumb must be an object',
    );
  });
});

describe('keeping a design within its limits', () => {
  it('fits whatever an edit makes into what the check takes', () => {
    const design = sample();
    const text = design.layers[0] as TextElement;
    const wild: TextElement = {
      ...text,
      x: 5000,
      y: -9999,
      w: -5,
      h: Number.NaN,
      rotation: 720 + 90,
      name: 'n'.repeat(200),
      text: 't'.repeat(3000),
      style: { ...text.style, size: 1000, tracking: -50, shadowAlpha: 2 },
    };
    expect(check({ ...design, layers: [wild] })).not.toBeNull();
    const fitted = fitElement(wild);
    expect(fitted).toMatchObject({ x: 4096, y: -4096, w: 0, h: 0, rotation: 90 });
    expect(fitted.style).toMatchObject({ size: 400, tracking: -20, shadowAlpha: 1 });
    expect(fitted.text).toHaveLength(2000);
    expect(check({ ...design, layers: [fitted] })).toBeNull();
    expect(normalRotation(-190)).toBe(170);
    expect(normalRotation(180)).toBe(-180);
    expect(normalRotation(45)).toBe(45);
  });

  it('has room for as many layers as the limit says', () => {
    const design = newThumbnailDesign();
    for (let index = 1; index <= THUMBNAIL_LIMITS.layers; index++) {
      design.layers.push(newElement('rect', `user-${index}`, `Box ${index}`));
    }
    expect(check(design)).toBeNull();
  });
});

describe('a design kept that does not pass', () => {
  it('keeps the layers and fields that do, and the style when it is a thumbnail style', () => {
    const design = sample();
    const broken = {
      styleId: 'someone:thumbnail.nice',
      options: { dim: 40 },
      styleHidden: true,
      theme: design.theme,
      layers: [
        ...design.layers,
        { ...design.layers[1], id: 'user-1', name: 'twice' },
        { ...design.layers[2], id: 'user-9', rotation: 9999 },
        { ...design.layers[0], id: 'title' },
        'junk',
      ],
      fields: { player: { kind: 'manual', value: 'Me' }, nope: { kind: 'source' } },
    };
    expect(check(broken)).not.toBeNull();
    const kept = keptThumbnailDesign(broken, CLASSIC_THEME);
    expect(kept?.dropped).toBe(5);
    expect(kept?.design).toMatchObject({
      styleId: 'someone:thumbnail.nice',
      options: { dim: 40 },
      styleHidden: true,
      layers: design.layers,
      fields: { player: { kind: 'manual', value: 'Me' } },
    });
    expect(check(kept?.design)).toBeNull();
  });

  it('starts in the default style for a style that is not one of a thumbnail', () => {
    expect(
      keptThumbnailDesign(
        {
          styleId: 'builtin:pp.classic',
          options: { x: 1 },
          layers: [],
          fields: 3,
        },
        CLASSIC_THEME,
      )?.design,
    ).toEqual({
      styleId: 'builtin:thumbnail.arc',
      options: {},
      styleHidden: false,
      layers: [],
      fields: {},
      theme: CLASSIC_THEME,
    });
    expect(keptThumbnailDesign({ styleId: '!', layers: [] }, CLASSIC_THEME)?.design.styleId).toBe(
      'builtin:thumbnail.arc',
    );
    expect(keptThumbnailDesign('nothing', CLASSIC_THEME)).toBeNull();
    expect(keptThumbnailDesign({ layers: 'no' }, CLASSIC_THEME)).toBeNull();
  });

  it('keeps the theme of the design when it is sound, and takes the given one, counted, when it is not', () => {
    const own = { ...CLASSIC_THEME, accent: '#12ab34' };
    const design = { ...newThumbnailDesign(), theme: own };
    expect(keptThumbnailDesign(design, CLASSIC_THEME)).toEqual({ design, dropped: 0 });
    const { theme: _theme, ...without } = design;
    const lost = keptThumbnailDesign(without, { ...CLASSIC_THEME, accent: '#ab3412' });
    expect(lost?.design.theme.accent).toBe('#ab3412');
    expect(lost?.dropped).toBe(1);
    const bad = keptThumbnailDesign(
      { ...design, theme: { ...own, accent: 'pink' } },
      CLASSIC_THEME,
    );
    expect(bad?.design.theme).toEqual(CLASSIC_THEME);
    expect(bad?.dropped).toBe(1);
  });

  it('is refused without a theme of its own or with one that is not a theme', () => {
    const { theme: _theme, ...without } = newThumbnailDesign();
    expect(check(without)).toMatch(/theme/);
    expect(check({ ...newThumbnailDesign(), theme: { accent: '#fff' } })).toMatch(/theme/);
  });
});
