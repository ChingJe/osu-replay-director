/**
 * Every element of the HUD shows a function of the play's state and the time alone: the display
 * after a fresh element's first `update(t)` is the display after the element has been updated
 * through the frames before `t`, and after it has skipped most of them.
 *
 * The export relies on it. A frame it goes through without drawing (a warm-up) does not update the
 * elements at all (`Compositor.advanceFrame`), so the first frame it draws is the first update
 * the elements get, however many frames came before. An element that keeps a value from the last
 * frame (a `previous`, a smoothing, a latch) would draw differently in a render that started in
 * the middle than in the whole one. The styles are taken from the registry, so an element added
 * later is checked too; each is tried at its options' extremes.
 */
import {
  BUILTIN_PACKS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  createRules,
  defaultOptions,
  defaultSkinIni,
} from '@ord/core';
import type { ElementType, OptionSpec, OptionValues, PlacedElement } from '@ord/core';
import { Container, Rectangle, Text, Texture } from 'pixi.js';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HudElement } from '../src/render/hud/element.ts';
import { HUD_STYLE_IDS, resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import type { HudStyle } from '../src/render/hud/hud-styles.ts';
import { preparePacks } from '../src/render/hud/pack/pack-resources.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { treeOf } from './display-tree.ts';
import { playedFrames } from './hud-play-frames.ts';
import type { Frame } from './hud-play-frames.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';

fakeTextMeasuring();

const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };
const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };
/** A texture of its own: one white pixel shown at a size, named so that what a sprite shows can be told. */
function picture(label: string, width: number, height: number): Texture {
  return new Texture({
    source: Texture.WHITE.source,
    frame: new Rectangle(0, 0, 1, 1),
    orig: new Rectangle(0, 0, width, height),
    label,
  });
}

/** A skin with every image and glyph, each its own texture, so that the skin's own elements draw. */
const TEXTURES = (() => {
  const images = new Map<string, Texture>();
  const named = (name: string): Texture => {
    if (!images.has(name)) images.set(name, picture(name, 40 + (name.length % 7) * 8, 30));
    return images.get(name)!;
  };
  const glyphs = new Map(
    [...'0123456789x.%,'].map((glyph) => [
      glyph,
      picture(glyph, 20 + (glyph.charCodeAt(0) % 5), 30),
    ]),
  );
  return {
    image: named,
    animation: (name: string) => [named(`${name}-0`), named(`${name}-1`)],
    frameDuration: () => 40,
    font: () => glyphs,
  } as unknown as SkinTextures;
})();

// ---- what an element shows ------------------------------------------------------------------

/** What an element shows: its display and its underlay, if it has one. */
function shownBy(part: HudElement): unknown {
  return [treeOf(part.display), part.underlay === undefined ? null : treeOf(part.underlay)];
}

// ---- the elements ---------------------------------------------------------------------------

/** The elements the styles of the registry make: each style at its options' extremes. */
interface Variant {
  readonly name: string;
  readonly make: () => HudElement;
}

/** The values of an option worth trying: its ends, its choices, and a few that stress its text. */
function extremesOf(spec: OptionSpec): (number | string | boolean)[] {
  switch (spec.kind) {
    case 'number':
      return [
        spec.min,
        spec.max,
        spec.min + Math.round((spec.max - spec.min) / spec.step / 2) * spec.step,
      ];
    case 'boolean':
      return [!spec.default];
    case 'enum':
      return spec.choices.map((choice) => choice.value);
    case 'image':
      return [...spec.choices];
    case 'colour':
      return ['#ff00aa'];
    case 'text':
    case 'template':
      return ['', 'Wide '.repeat(Math.min(12, Math.floor(spec.maxLength / 5)))];
    case 'font':
    case 'packFont':
    case 'asset':
      return [];
  }
}

/** Makes the element of a style with `options`, laid out in the full HD frame. */
function made(options: OptionValues, hud: HudStyle): HudElement {
  const context = {
    skin: { textures: TEXTURES, ini: defaultSkinIni() },
    hitWindows: WINDOWS,
    theme: CLASSIC_THEME,
    colours: {
      accent: 0xff66aa,
      judgement: { 300: 0x66ccff, 100: 0x88ff66, 50: 0xffcc66, miss: 0xff6666 },
    },
    media: new AssetMedia(),
    background: () => null,
  };
  const part =
    hud.placement === 'box'
      ? hud.create(context, options, hud.defaultBox)
      : hud.create(context, options);
  if (hud.placement === 'fill') {
    (part as HudElement & { resize(width: number, height: number): void }).resize(
      hud.defaultBox.width,
      hud.defaultBox.height,
    );
  }
  part.setVisible(true);
  part.layout(FULL_HD);
  return part;
}

function variantsOf(styleId: string): Variant[] {
  const definition = BUILTIN_STYLES.get(styleId)!;
  const variants: Variant[] = [];
  const add = (name: string, options: OptionValues): void => {
    const element: PlacedElement = {
      id: 'e',
      type: definition.type as ElementType,
      styleId,
      options,
      rect: null,
      anchor: 'auto',
      rotation: 0,
      opacity: 1,
      locked: false,
      name: null,
      visible: true,
      scenes: ['gameplay'],
    };
    const resolved = resolveHudStyle(element);
    if (!('style' in resolved)) throw new Error(`${styleId} is not drawn`);
    expect(resolved.warning, styleId).toBeNull();
    variants.push({ name, make: () => made(resolved.options, resolved.style) });
  };
  const defaults = defaultOptions(definition.options);
  add(`${styleId} (defaults)`, defaults);
  for (const spec of definition.options) {
    for (const value of extremesOf(spec)) {
      add(`${styleId} (${spec.key} = ${String(value)})`, { ...defaults, [spec.key]: value });
    }
  }
  return variants;
}

// ---- the comparison -------------------------------------------------------------------------

/** The frames an element is brought to; an update at each of them is what a drawn frame does. */
function update(part: HudElement, frame: Frame): void {
  part.update(frame.hud, frame.time);
}

/**
 * What differs at frame `at`: a fresh element updated there only, one updated at every frame up to
 * it, and one updated every `skip`th frame (a warm-up that skipped most of them). Empty when the
 * element is a function of the frame alone.
 */
function differencesAt(make: () => HudElement, frames: readonly Frame[], at: number, skip = 37) {
  const fresh = make();
  update(fresh, frames[at]!);
  const expected = shownBy(fresh);
  const everyFrame = make();
  const sparse = make();
  for (let i = 0; i <= at; i++) {
    update(everyFrame, frames[i]!);
    if (i % skip === 0 || i === at) update(sparse, frames[i]!);
  }
  const found: string[] = [];
  if (JSON.stringify(shownBy(everyFrame)) !== JSON.stringify(expected)) found.push('every frame');
  if (JSON.stringify(shownBy(sparse)) !== JSON.stringify(expected)) found.push('every 37th frame');
  for (const part of [fresh, everyFrame, sparse]) part.destroy();
  return found;
}

/** Frame indexes to compare at: the start, shortly after it, and a spread over the play. */
function checkpoints(count: number): number[] {
  return [
    0,
    3,
    Math.floor(count * 0.2),
    Math.floor(count * 0.45),
    Math.floor(count * 0.7),
    count - 1,
  ];
}

describe('the elements of the HUD', () => {
  const stable = playedFrames(createRules({ client: 'stable' }), 50, 14_000);
  const lazer = playedFrames(createRules({ client: 'lazer' }), 50, 14_000);

  // A pack's element draws nothing until its pictures and fonts have loaded (or failed).
  beforeAll(async () => {
    await preparePacks(BUILTIN_PACKS.map(({ manifest }) => ({ sha256: null, manifest })));
  });

  it('draw something: most styles show parts at some frame of the play', () => {
    const empty = HUD_STYLE_IDS.filter((styleId) => {
      const part = variantsOf(styleId)[0]!.make();
      let shown = false;
      for (const frame of stable) {
        update(part, frame);
        const [tree] = shownBy(part) as [{ children?: unknown[] }];
        shown ||= (tree.children?.length ?? 0) > 0;
      }
      part.destroy();
      return !shown;
    });
    expect(empty).toEqual([]);
  });

  it('are drawn for every style the renderer draws, with the play going through hits, misses and a spinner', () => {
    expect(HUD_STYLE_IDS.length).toBeGreaterThan(40);
    expect(stable.length).toBeGreaterThan(200);
    // The play really changes what the elements read: the combo grows and breaks, health drops.
    const combos = stable.map((frame) => frame.hud.combo);
    expect(Math.max(...combos)).toBeGreaterThan(5);
    expect(combos.some((combo, i) => i > 0 && combo < combos[i - 1]!)).toBe(true);
    expect(Math.min(...stable.map((frame) => frame.hud.health))).toBeLessThan(0.9);
  });

  it.each(HUD_STYLE_IDS.map((id) => [id]))(
    '%s shows the same after a fresh update as after the frames before it',
    (styleId) => {
      const variants = variantsOf(styleId);
      expect(variants.length).toBeGreaterThan(0);
      const failures: string[] = [];
      for (const variant of variants) {
        for (const frames of [stable, lazer]) {
          for (const at of checkpoints(frames.length)) {
            const found = differencesAt(variant.make, frames, at);
            if (found.length > 0) {
              failures.push(
                `${variant.name} at ${frames[at]!.time} ms: differs after ${found.join(', ')}`,
              );
            }
          }
        }
      }
      expect(failures).toEqual([]);
    },
    120_000,
  );

  it('catches an element that keeps the last frame’s value', () => {
    /** A counter that shows what it saw last when the number did not change much: not a function of the frame. */
    class Keeping implements HudElement {
      readonly display = new Container();
      private readonly label = new Text({ text: '' });
      private previous = 0;
      constructor() {
        this.display.addChild(this.label);
      }
      layout(): void {}
      update(state: Readonly<HudState>): void {
        const shown = Math.abs(state.combo - this.previous) > 3 ? state.combo : this.previous;
        this.previous = shown;
        this.label.text = String(shown);
      }
      setVisible(): void {}
      destroy(): void {
        this.display.destroy({ children: true });
      }
    }
    const found = checkpoints(stable.length).flatMap((at) =>
      differencesAt(() => new Keeping(), stable, at),
    );
    expect(found.length).toBeGreaterThan(0);
    // And one that shows its state as it is passes.
    class Plain extends Keeping {
      override update(state: Readonly<HudState>): void {
        this.display.children[0]!.position.x = state.combo;
        (this.display.children[0] as Text).text = String(state.combo);
      }
    }
    expect(
      checkpoints(stable.length).flatMap((at) => differencesAt(() => new Plain(), stable, at)),
    ).toEqual([]);
  });
});
