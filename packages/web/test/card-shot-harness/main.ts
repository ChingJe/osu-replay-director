/// <reference types="vite/client" />
// A page that draws a card of the scenes (player card, beatmap card) from its built-in pack with
// the made-up sample play and pictures it is given, at any moment of the card's own time, for
// `card-shots.e2e.ts`. It is built with Vite and opened in Electron; the test calls
// `window.__cardShots.draw`, which returns the frame as a PNG data URL.
import { AssetMedia } from '../../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../../src/render/media/asset-media.ts';
import { pictureKey } from '../../src/render/media/pictures.ts';
import { Application, BlurFilter, Graphics, ImageSource, Sprite, Texture } from 'pixi.js';
import { BUILTIN_LAYOUT_PRESETS, BUILTIN_PACKS, SAMPLE_SCENE_DATA } from '@ord/core';
import type { ComponentTheme, FontId, OptionValues, SceneData } from '@ord/core';
import '../../src/fonts.css';
import { useSoftwareTextCanvases } from '../../src/render/text-canvas.ts';
import { createScenePackView } from '../../src/scenes/scene-pack-view.ts';
import type { ScenePackSource } from '../../src/scenes/scene-pack-view.ts';
import { loadTexture } from '../../src/scenes/scene-images.ts';
import './look-harness.ts';

/** The pictures a card shows, as data URLs of images the browser can read (PNG, or SVG). */
export interface ShotPictures {
  avatar?: string;
  background?: string;
  cover?: string;
  badges?: string[];
}

export interface CardShot {
  /** The built-in pack's id (`builtin:playerCard.arc`). */
  pack: string;
  /** The play: with the osu! API, without it, or Auto's. */
  variant: 'online' | 'offline' | 'auto' | 'failed';
  options?: OptionValues;
  /** The id of the built-in layout preset whose theme the card is drawn in (`builtin:arc`). */
  preset: string;
  /** Ms of the card's own time, and the clip's length (the card's natural length for no speed-up). */
  sceneTime: number;
  duration: number;
  width: number;
  height: number;
  pictures: ShotPictures;
  /** A pale background and the theme's text colours turned dark, for a look without plates. */
  bright?: boolean;
  /** Draws all three font roles of the theme in this font (a shipped font's id). */
  font?: FontId;
  /** The widest contents the figures of a card can have: a five-digit combo, the lazer client, no website data. */
  wide?: boolean;
}

declare global {
  interface Window {
    __cardShots?: {
      /** The card over its background as a PNG data URL. */
      draw(shot: CardShot): Promise<string>;
    };
  }
}

useSoftwareTextCanvases();

const COVER_URL = 'https://assets.ppy.sh/user-cover-presets/1/sample.jpg';

/** The bytes of a picture given as a data URL, re-encoded as a PNG (the media reads PNGs). */
async function pngBytes(dataUrl: string): Promise<Uint8Array> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth || 1600;
  canvas.height = image.naturalHeight || 900;
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (made) => (made === null ? reject(new Error('no PNG')) : resolve(made)),
      'image/png',
    ),
  );
  return new Uint8Array(await blob.arrayBuffer());
}

/** A picture given as any data URL the browser reads, as a PNG data URL (SVG cannot be a bitmap). */
async function toPng(dataUrl: string): Promise<string> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth || 1600;
  canvas.height = image.naturalHeight || 900;
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

/** The play the card shows, with the pictures given counted as downloaded. */
function dataOf(shot: CardShot): SceneData {
  const sample = structuredClone(SAMPLE_SCENE_DATA) as SceneData;
  const pictures: Record<string, string> = {};
  if (shot.variant === 'offline' || shot.variant === 'auto') {
    sample.player.online = null;
    sample.beatmap.online = null;
    sample.online = null;
  }
  if (shot.variant === 'auto') {
    sample.player = { name: 'Auto', playedAt: null, online: null };
    sample.play.auto = true;
  }
  if (shot.variant === 'failed') {
    sample.play.grade = 'F';
    sample.play.pp = null;
    sample.play.fcPp = null;
    sample.play.counts = { count300: 301, count100: 31, count50: 6, countMiss: 14 };
    sample.play.maxCombo = 214;
    sample.play.score = 18_906_430;
    sample.play.accuracy = 0.8873;
    sample.play.failed = { atMs: 58_000, fraction: 0.453 };
    if (sample.online !== null) sample.online.topPlayIndex = null;
  }
  if (shot.wide === true) {
    sample.play.maxCombo = 99_999;
    sample.play.client = 'lazer';
    // Without the website's data the row gains the `offline` figure.
    sample.player.online = null;
    sample.beatmap.online = null;
    sample.online = null;
  }
  const user = sample.player.online;
  if (shot.pictures.background !== undefined)
    sample.beatmap.backgroundUrl = 'ord://shot/background';
  if (user !== null && shot.pictures.cover !== undefined) {
    user.coverUrl = COVER_URL;
    pictures[COVER_URL] = 'cover';
  }
  if (user !== null) {
    user.badgeList.forEach((badge, at) => {
      if (shot.pictures.badges?.[at] === undefined) return;
      pictures[badge.imageUrl] = `badge${at}`;
    });
  }
  return { ...sample, pictures };
}

/** The theme with dark text, for a pale background. */
function darkText(theme: ComponentTheme): ComponentTheme {
  return {
    ...theme,
    colours: { ...theme.colours, text: '#14110c', muted: '#5a564f' },
  };
}

window.__cardShots = {
  async draw(given) {
    const pictures: ShotPictures = {};
    if (given.pictures.avatar !== undefined) pictures.avatar = await toPng(given.pictures.avatar);
    if (given.pictures.background !== undefined)
      pictures.background = await toPng(given.pictures.background);
    if (given.pictures.cover !== undefined) pictures.cover = await toPng(given.pictures.cover);
    if (given.pictures.badges !== undefined)
      pictures.badges = await Promise.all(given.pictures.badges.map(toPng));
    const shot: CardShot = { ...given, pictures };
    const manifest = BUILTIN_PACKS.find((entry) => entry.manifest.id === shot.pack)?.manifest;
    if (manifest === undefined) throw new Error(`${shot.pack} is not a built-in pack`);
    const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === shot.preset);
    if (preset === undefined) throw new Error(`${shot.preset} is not a built-in layout preset`);
    // A built-in preset draws everything in one theme: the cards' is the preset's.
    const presetTheme = preset.parts.scenes.playerCard[0]!.theme;
    const sceneTheme =
      shot.font === undefined
        ? presetTheme
        : { ...presetTheme, fonts: { display: shot.font, body: shot.font, numbers: shot.font } };
    const data = dataOf(shot);
    // The pictures the website gives, by the name of the hash the scene data holds for them.
    const byKey = new Map<string, string>();
    if (shot.pictures.cover !== undefined) byKey.set(pictureKey('cover'), shot.pictures.cover);
    for (const [at, badge] of (shot.pictures.badges ?? []).entries()) {
      byKey.set(pictureKey(`badge${at}`), badge);
    }
    const decoder: PictureDecoder = {
      async fetch(key) {
        const source = byKey.get(key);
        return source === undefined ? null : pngBytes(source);
      },
      async still(bytes) {
        const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]));
        return new Texture({
          source: new ImageSource({ resource: bitmap, autoGarbageCollect: false }),
        });
      },
      async animation() {
        throw new Error('No animations here.');
      },
    };
    const media = new AssetMedia(decoder);
    const app = new Application();
    await app.init({
      width: shot.width,
      height: shot.height,
      background: shot.bright === true ? 0xe9e5dc : 0x000000,
      preference: 'webgl',
      antialias: true,
      preserveDrawingBuffer: true,
      autoStart: false,
    });
    const pack = { manifest, sha256: null } as ScenePackSource;
    const view = await createScenePackView(
      {
        pack,
        options: shot.options ?? {},
        theme: shot.bright === true ? darkText(sceneTheme) : sceneTheme,
        data,
        media,
      },
      {
        avatar:
          shot.variant === 'offline' || shot.variant === 'auto'
            ? null
            : (shot.pictures.avatar ?? null),
        background: shot.pictures.background ?? null,
      },
    );
    // The website's pictures load on first use: wait for them before the frame is drawn.
    view.layout({ width: shot.width, height: shot.height });
    view.update(shot.sceneTime, shot.duration);
    await Promise.all([...byKey.keys()].map((key) => media.use(key).loaded));
    // The scene's own background clip: the beatmap's picture, blurred and dimmed.
    const background = manifest.scene?.background;
    const texture = await loadTexture(shot.pictures.background ?? null);
    if (texture !== null && background !== undefined && shot.bright !== true) {
      const fill = new Sprite(texture);
      const scale = Math.max(shot.width / texture.width, shot.height / texture.height);
      fill.scale.set(scale);
      fill.position.set(
        (shot.width - texture.width * scale) / 2,
        (shot.height - texture.height * scale) / 2,
      );
      fill.filters = [new BlurFilter({ strength: ((background.blur ?? 0) * shot.height) / 1080 })];
      app.stage.addChild(fill);
      app.stage.addChild(
        new Graphics()
          .rect(0, 0, shot.width, shot.height)
          .fill({ color: 0x000000, alpha: background.dim ?? 0 }),
      );
    }
    app.stage.addChild(view.display);
    view.update(shot.sceneTime, shot.duration);
    app.render();
    const url = app.canvas.toDataURL('image/png');
    app.stage.removeChild(view.display);
    view.destroy();
    app.destroy(true, { children: true });
    return url;
  },
};
