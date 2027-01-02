import type { ElementClipType } from '@ord/core/edit';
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
import type { OptionSpec, OptionValues } from '@ord/core';
import { Container, Rectangle, Text, Texture } from 'pixi.js';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HudElement } from '../src/render/hud/element.ts';
import { HUD_STYLE_IDS, resolveHudStyle } from '../src/render/hud/hud-styles.ts';
import type { HudStyle } from '../src/render/hud/hud-styles.ts';
import { preparePacks } from '../src/render/pack/pack-resources.ts';
import type { AssetMedia } from '../src/render/media/asset-media.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import {
  checkpoints,
  differencesAt,
  drawsSomething,
  textsShown,
  update,
} from './element-history.ts';
import { playedFrames } from './hud-play-frames.ts';
import type { Frame } from './hud-play-frames.ts';
import { useRecordingCanvases } from './recording-canvas.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';

fakeTextMeasuring();
useRecordingCanvases();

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

const pictures = new Map<string, Texture>();
function named(name: string): Texture {
  if (!pictures.has(name)) pictures.set(name, picture(name, 40 + (name.length % 7) * 8, 30));
  return pictures.get(name)!;
}

/** A skin with every image and glyph, each its own texture, so that the skin's own elements draw. */
const TEXTURES = (() => {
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

const MEDIA = (() => {
  const shown = (key: string) => ({
    textureAt: (time: number) => named(`${key} at ${Math.floor(time / 100)}`),
  });
  return {
    use: shown,
    useVideo: shown,
    release: () => {},
    releaseVideo: () => {},
    announce: () => {},
    peek: () => undefined,
  } as unknown as AssetMedia;
})();
const LIBRARY_FILE = 'f'.repeat(64);

const WITH_TEXT: ReadonlySet<string> = new Set(
  BUILTIN_PACKS.filter(({ manifest }) =>
    JSON.stringify(manifest.root).includes('"type":"text"'),
  ).map(({ manifest }) => manifest.id),
);

/** Their words are off at first: a phone writes over the bottom of the picture, where they are. */
const WORDS_OFF: ReadonlySet<string> = new Set([
  'builtin:strainGraph.hairline-vertical',
  'builtin:strainGraph.visor-vertical',
]);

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
    case 'asset':
      return [''];
    case 'font':
    case 'packFont':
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
    media: MEDIA,
    background: () => named('background'),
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
    const element = { type: definition.type as ElementClipType, styleId, options };
    const resolved = resolveHudStyle(element, 'horizontal');
    if (!('style' in resolved)) throw new Error(`${styleId} is not drawn`);
    expect(resolved.warning, styleId).toBeNull();
    variants.push({ name, make: () => made(resolved.options, resolved.style) });
  };
  const defaults = {
    ...defaultOptions(definition.options),
    ...Object.fromEntries(
      definition.options
        .filter(({ kind }) => kind === 'asset')
        .map(({ key }) => [key, LIBRARY_FILE]),
    ),
  };
  add(`${styleId} (defaults)`, defaults);
  for (const spec of definition.options) {
    for (const value of extremesOf(spec)) {
      add(`${styleId} (${spec.key} = ${String(value)})`, { ...defaults, [spec.key]: value });
    }
  }
  return variants;
}

describe('the elements of the HUD', () => {
  const stable = playedFrames(createRules({ client: 'stable' }), 100, 14_000);
  const lazer = playedFrames(createRules({ client: 'lazer' }), 100, 14_000);

  // A pack's element draws nothing until its pictures and fonts have loaded (or failed).
  beforeAll(async () => {
    await preparePacks(BUILTIN_PACKS.map(({ manifest }) => ({ sha256: null, manifest })));
  });

  const shownFrame = (play: readonly Frame[], type: string): Frame =>
    play.findLast(({ hud }) => {
      if (type === 'countdown') return hud.countdown !== null;
      if (type === 'skip') return hud.showSkip;
      return hud.combo > 0 && hud.combo < hud.maxCombo!;
    })!;

  it.each([
    ['stable', stable],
    ['lazer', lazer],
  ])('draw something: every style has ink, its text and its figure on a %s play', (_, play) => {
    const missing = HUD_STYLE_IDS.flatMap((styleId) => {
      const { type } = BUILTIN_STYLES.get(styleId)!;
      const frame = shownFrame(play, type);
      const part = variantsOf(styleId)[0]!.make();
      update(part, frame);
      const ink = drawsSomething(part);
      const texts = textsShown(part);
      part.destroy();
      if (!ink) return [`${styleId}: nothing`];
      if (!WITH_TEXT.has(styleId) || WORDS_OFF.has(styleId)) return [];
      if (texts.length === 0) return [`${styleId}: no text`];
      if (type !== 'combo' && type !== 'score') return [];
      const figures = texts.map((text) => Number(text.replace(/\D/g, '')));
      return figures.includes(frame.hud[type]) ? [] : [`${styleId}: ${texts.join(' ')}`];
    });
    expect(missing).toEqual([]);
  });

  it('are drawn for every style the renderer draws, with the play going through hits, misses and a spinner', () => {
    expect(HUD_STYLE_IDS.length).toBeGreaterThan(40);
    expect(stable.length).toBeGreaterThan(100);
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
      for (const [index, variant] of variants.entries()) {
        const isDefaults = index === 0;
        const plays = isDefaults ? [stable, lazer] : [index % 2 === 0 ? stable : lazer];
        for (const frames of plays) {
          const found = differencesAt(variant.make, frames, checkpoints(frames));
          failures.push(...found.map((difference) => `${variant.name} at ${difference}`));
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
    const found = differencesAt(() => new Keeping(), stable, checkpoints(stable));
    expect(found.length).toBeGreaterThan(0);
    // And one that shows its state as it is passes.
    class Plain extends Keeping {
      override update(state: Readonly<HudState>): void {
        this.display.children[0]!.position.x = state.combo;
        (this.display.children[0] as Text).text = String(state.combo);
      }
    }
    expect(differencesAt(() => new Plain(), stable, checkpoints(stable))).toEqual([]);
  });

  it.each([
    { sharing: false, where: 'where the combo breaks', compared: checkpoints(stable)[1]! },
    { sharing: true, where: 'where the combo stays', compared: checkpoints(stable)[5]! },
  ])(
    'catches an element a frame behind $where (a value shared by all: $sharing)',
    ({ sharing, compared }) => {
      expect(stable[compared]!.hud.combo !== stable[compared - 1]!.hud.combo).toBe(!sharing);
      const shared = { combo: 0 };
      const behind = (): HudElement => {
        const display = new Container();
        const kept = sharing ? shared : { combo: 0 };
        return {
          display,
          layout: () => {},
          update: ({ combo }) => {
            display.position.x = kept.combo;
            kept.combo = combo;
          },
          setVisible: () => {},
          destroy: () => display.destroy(),
        };
      };
      expect(differencesAt(behind, stable, [compared])).toContain(
        `${stable[compared]!.time} ms: after every frame`,
      );
    },
  );
});
