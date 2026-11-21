/// <reference types="vite/client" />
// A page that draws the scenes and the failure effects with made-up data, for the scene
// screenshots (`scenes.e2e.ts`). It is built with Vite and opened in Electron; the test calls
// `window.__sceneHarness` and saves the PNGs it returns.
import { Application, Container, Graphics, Text, Texture } from 'pixi.js';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_PACKS,
  BUILTIN_STYLES,
  CLASSIC_THEME,
  DEFAULT_SCENE_STYLE,
  classicThemeWithAccent,
  resolveSceneLooks,
  sceneStyleTemplate,
} from '@ord/core';
import type { OptionValues } from '@ord/core';
import type { FailureStyle, SceneKind } from '@ord/core';
import { BackgroundView } from '../../src/render/background-view.ts';
import { PlayLook } from '../../src/render/play-look.ts';
import { createFailureEffect } from '../../src/scenes/failure-effect.ts';
import { createScenePackView } from '../../src/scenes/scene-pack-view.ts';
import type { ScenePackSource } from '../../src/scenes/scene-pack-view.ts';
import { createTemplateSceneView } from '../../src/scenes/scene-view.ts';
import type { SceneView, TemplateLook } from '../../src/scenes/scene-view.ts';
import '../../src/fonts.css';
import { useSoftwareTextCanvases } from '../../src/render/text-canvas.ts';
import { sampleSceneData } from '../../../../test-support/scene-data.ts';
import { builtinSceneTemplate } from '../../../../test-support/scene-templates.ts';

export interface SceneShot {
  kind: SceneKind;
  align: 'center' | 'left';
  online: boolean;
  failed: boolean;
  /** Draw the play without the beatmap's difficulty data (a failed play then shows a bar). */
  noStrains?: boolean;
  /** Give the play's strain a reading skill (a made-up wave), as the calculator reports one. */
  reading?: boolean;
  /** Ms into the scene, and the scene's length. */
  sceneTime: number;
  duration: number;
  width: number;
  height: number;
  accent?: string;
  /**
   * Whether a background image (a made-up gradient) is drawn behind the card, blurred and dimmed
   * as the template's background says: a card draws none itself, a background clip does.
   */
  background: boolean;
  /**
   * A scene style to draw instead of the built-in template of `kind` (with `options`, in the
   * theme of the built-in preset `preset`, or the classic theme).
   */
  styleId?: string;
  options?: OptionValues;
  preset?: string;
}

export interface FailureShot {
  style: FailureStyle;
  progress: number;
  effectMs: number;
  width: number;
  height: number;
}

declare global {
  interface Window {
    __sceneHarness?: {
      scene(shot: SceneShot): Promise<string>;
      failure(shot: FailureShot): Promise<string>;
      compare(
        a: string,
        b: string,
      ): Promise<{ pixels: number; most: number; where: [number, number][] }>;
      /** The colours (r, g, b) of the picture at the given points (picture pixels). */
      sample(picture: string, points: [number, number][]): Promise<[number, number, number][]>;
    };
  }
}

/** A made-up picture as a blob URL: soft colour blobs, like a beatmap background. */
async function pictureUrl(width: number, height: number, hues: number[]): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  const base = context.createLinearGradient(0, 0, width, height);
  base.addColorStop(0, '#1a1426');
  base.addColorStop(1, '#0c1220');
  context.fillStyle = base;
  context.fillRect(0, 0, width, height);
  hues.forEach((hue, i) => {
    const x = width * (0.2 + 0.55 * ((i * 0.37) % 1));
    const y = height * (0.25 + 0.5 * ((i * 0.61) % 1));
    const blob = context.createRadialGradient(x, y, 0, x, y, width * 0.4);
    blob.addColorStop(0, `hsla(${hue}, 60%, 50%, 0.9)`);
    blob.addColorStop(1, `hsla(${hue}, 60%, 50%, 0)`);
    context.fillStyle = blob;
    context.fillRect(0, 0, width, height);
  });
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
  return URL.createObjectURL(blob);
}

/** The RGBA pixels of a PNG data URL. */
async function pixels(url: string): Promise<Uint8ClampedArray> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, image.width, image.height).data;
}

async function application(width: number, height: number): Promise<Application> {
  const app = new Application();
  await app.init({
    width,
    height,
    background: 0x000000,
    preference: 'webgl',
    antialias: true,
    preserveDrawingBuffer: true,
    autoStart: false,
  });
  return app;
}

async function snapshot(app: Application): Promise<string> {
  app.render();
  return app.canvas.toDataURL('image/png');
}

/** A stand-in for the gameplay: circles and a slider on a dark playfield. */
function fakeGameplay(width: number, height: number): Container {
  const stage = new Container();
  stage.addChild(new Graphics().rect(0, 0, width, height).fill(0x151020));
  // The background picture, which stays where it is under a failure effect.
  stage.addChild(
    new Graphics()
      .rect(width * 0.1, height * 0.1, width * 0.8, height * 0.06)
      .fill(0x35506e)
      .rect(width * 0.1, height * 0.84, width * 0.8, height * 0.06)
      .fill(0x35506e),
  );
  const play = new Container();
  play.label = 'play';
  stage.addChild(play);
  const s = height / 1080;
  const circle = (x: number, y: number, colour: number, label: string): void => {
    play.addChild(
      new Graphics()
        .circle(x * s, y * s, 82 * s)
        .fill(0x16181d)
        .stroke({ width: 11 * s, color: 0xf2f4f8 })
        .circle(x * s, y * s, 64 * s)
        .stroke({ width: 4 * s, color: colour }),
    );
    const text = new Text({
      text: label,
      style: { fill: 0xf2f4f8, fontSize: 80 * s, fontFamily: 'Inter' },
    });
    text.anchor.set(0.5);
    text.position.set(x * s, y * s);
    stage.addChild(text);
  };
  play.addChild(
    new Graphics()
      .moveTo(620 * s, 640 * s)
      .quadraticCurveTo(820 * s, 820 * s, 1060 * s, 700 * s)
      .stroke({ width: 150 * s, color: 0xff7ab8, cap: 'round' }),
  );
  circle(620, 640, 0xff7ab8, '1');
  circle(980, 380, 0x7cc4ff, '2');
  circle(1300, 520, 0x8fe3a5, '3');
  return stage;
}

/** What draws a scene: a template, or a built-in style pack of a card. */
type SceneLook =
  | { kind: 'template'; look: TemplateLook }
  | { kind: 'pack'; pack: ScenePackSource; options: OptionValues };

/** The look of a scene in the style `styleId` with `options` (completed with the defaults). */
function styledLook(kind: SceneShot['kind'], styleId: string, options: OptionValues): SceneLook {
  const scenes = { ...BUILTIN_LAYOUT_PRESETS[0]!.scenes, [kind]: { styleId, options } };
  const choice = resolveSceneLooks(scenes, BUILTIN_STYLES).scenes[kind];
  const pack = BUILTIN_PACKS.find((entry) => entry.manifest.id === choice.styleId);
  if (pack !== undefined) {
    const manifest = { ...pack.manifest, scene: pack.manifest.scene! };
    return { kind: 'pack', pack: { manifest, sha256: null }, options: choice.options };
  }
  return {
    kind: 'template',
    look: { template: sceneStyleTemplate(choice.styleId)!, options: choice.options },
  };
}

/** The card a shot draws: the settings' (the intro cards centred or left), or the style it names. */
function shotLook(shot: SceneShot): SceneLook {
  if (shot.styleId !== undefined) return styledLook(shot.kind, shot.styleId, shot.options ?? {});
  if (shot.kind === 'playerCard' || shot.kind === 'beatmapCard') {
    return styledLook(shot.kind, `builtin:${shot.kind}.classic`, { align: shot.align });
  }
  return {
    kind: 'template',
    look: { template: builtinSceneTemplate(), options: {} },
  };
}

// Drawn as the video draws its scenes: with the text canvases in software (the renderer installs
// this for the page it makes; this page has no renderer). On a canvas the GPU accelerates, the
// edges of a large letter come out a level off in a few pixels, differently each time.
useSoftwareTextCanvases();

window.__sceneHarness = {
  async sample(picture, points) {
    const data = await pixels(picture);
    const width = Math.round(Math.sqrt((data.length / 4) * (16 / 9)));
    return points.map(([x, y]) => {
      const at = (y * width + x) * 4;
      return [data[at]!, data[at + 1]!, data[at + 2]!];
    });
  },
  async compare(a, b) {
    const [first, second] = await Promise.all([pixels(a), pixels(b)]);
    if (first.length !== second.length) {
      return { pixels: Number.POSITIVE_INFINITY, most: 255, where: [] };
    }
    const width = Math.round(Math.sqrt((first.length / 4) * (16 / 9)));
    const where: [number, number][] = [];
    let count = 0;
    let most = 0;
    for (let i = 0; i < first.length; i += 4) {
      let differs = false;
      for (let c = 0; c < 4; c++) {
        const d = Math.abs(first[i + c]! - second[i + c]!);
        if (d > 0) differs = true;
        most = Math.max(most, d);
      }
      if (differs) {
        count++;
        // Where the first few differ (the width of a 16:9 picture), for telling what drew them.
        if (where.length < 40) where.push([(i / 4) % width, Math.floor(i / 4 / width)]);
      }
    }
    return { pixels: count, most, where };
  },

  async scene(shot) {
    const app = await application(shot.width, shot.height);
    const look = shotLook(shot);
    const data = sampleSceneData({ online: shot.online, failed: shot.failed });
    if (shot.noStrains === true) data.beatmap.strains = null;
    if (shot.reading === true && data.beatmap.strains !== null) {
      const { skills } = data.beatmap.strains;
      skills.reading = (skills.aim ?? []).map((_, i) => 1.2 + Math.cos(i / 11));
    }
    const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === shot.preset);
    const theme =
      preset?.theme ?? classicThemeWithAccent(shot.accent ?? DEFAULT_SCENE_STYLE.accent);
    const avatar = shot.online ? await pictureUrl(256, 256, [250, 290]) : null;
    const view: SceneView =
      look.kind === 'pack'
        ? await createScenePackView(
            { pack: look.pack, options: look.options, theme, data },
            { avatar, background: null },
          )
        : await createTemplateSceneView(look.look, data, theme);
    const background =
      look.kind === 'pack' ? look.pack.manifest.scene.background : look.look.template.background;
    let behind: BackgroundView | null = null;
    let picture: Texture | null = null;
    if (shot.background) {
      const image = new Image();
      image.src = await pictureUrl(1280, 720, [320, 200, 30]);
      await image.decode();
      picture = Texture.from(await createImageBitmap(image));
      behind = new BackgroundView(picture);
      const { blur, dim } = background as { blur: number; dim: number };
      behind.update(
        { width: shot.width, height: shot.height },
        { blur: (blur * shot.height) / 1080, dim },
      );
      app.stage.addChild(behind.display);
    }
    app.stage.addChild(view.display);
    view.layout({ width: shot.width, height: shot.height });
    view.update(shot.sceneTime, shot.duration);
    const url = await snapshot(app);
    app.stage.removeChild(view.display);
    view.destroy();
    behind?.destroy();
    picture?.destroy(true);
    app.destroy(true, { children: true });
    return url;
  },

  async failure(shot) {
    const app = await application(shot.width, shot.height);
    const gameplay = fakeGameplay(shot.width, shot.height);
    const effect = createFailureEffect(shot.style, {
      data: sampleSceneData({ online: false, failed: true }),
      theme: CLASSIC_THEME,
    });
    app.stage.addChild(gameplay, effect.display);
    effect.gameplayTime(14_000, shot.progress, shot.effectMs, 1);
    const play = gameplay.getChildByLabel('play')!;
    // The whole picture and the play alone, as the renderer gives them to the effect.
    effect.update({ stage: gameplay, play: new PlayLook(gameplay, () => [play]) }, shot.progress, {
      width: shot.width,
      height: shot.height,
    });
    const url = await snapshot(app);
    app.stage.removeChild(effect.display);
    effect.destroy();
    app.destroy(true, { children: true });
    return url;
  },
};
