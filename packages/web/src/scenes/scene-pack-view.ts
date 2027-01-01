/**
 * Draws a scene from a style pack (`PackRenderer`) at any instant of the scene, for the player's
 * preview and the export alike: a pure function of the moment, the clip's length, the play's
 * scene data, the pack's options and the theme, with nothing kept from one frame to the next.
 *
 * The pictures a card can show are the player's avatar, the beatmap's background, the website's
 * covers and badges, and the files of the library (the window's `AssetMedia`, as the HUD's
 * elements use it; one that moves shows the frame of the card's time).
 *
 * The pack's box is the reference frame of its orientation; the card is as large as fits in the
 * frame in those proportions, centred. The pack runs on the scene's clock (`sceneClock`), faster in
 * a clip shorter than its natural length; the card's own entrance and exit (`cardLook`) and what
 * `scene.exit` starts keep their real length. The scene is transparent: whatever lies under it
 * shows (the beatmap's picture is a clip of its own).
 */

import { framedSitesOf, registerFramedSites } from '../render/pack/framed-sites.ts';
import { Container } from 'pixi.js';
import type { Texture } from 'pixi.js';
import {
  DEFAULT_BOARD_QUERY,
  sceneClock,
  sceneDataForCard,
  sceneDataForSecond,
  scenePlayData,
  sceneTimingOf,
  paramValues,
  setSidedValues,
} from '@ord/core';
import type {
  BoardQuery,
  ComponentTheme,
  FrameScope,
  ImageRef,
  OptionValues,
  ResolvedSceneTiming,
  SceneClock,
  SceneData,
  SceneTiming,
  StylePackManifest,
  Value,
} from '@ord/core';
import { sidesOf } from '@ord/core/edit';
import type { PlayNumber } from '@ord/core/edit';
import { loadHudFont } from '../render/hud/font.ts';
import { windowAssetMedia } from '../render/media/asset-media.ts';
import type { AssetMedia, Picture } from '../render/media/asset-media.ts';
import { windowModIcons } from '../render/media/mod-icon-store.ts';
import type { ModIconStore } from '../render/media/mod-icon-store.ts';
import { pictureKey, pictureKeyOfUrl } from '../render/media/pictures.ts';
import { flagKey } from '../render/media/flag-files.ts';
import { PackRenderer } from '../render/pack/pack-renderer.ts';
import type { PackFailure } from '../render/pack/undrawn.ts';
import type { PackSource } from '../render/pack/pack-resources.ts';
import type { DrawablePicture } from '../render/pack/pack-view.ts';
import { ShownValues } from '../render/shown-values.ts';
import { destroyImageTexture } from '../render/skin-textures.ts';
import { loadTexture } from './scene-images.ts';
import { CardPlay } from './card-play.ts';
import type { CardRead } from './card-play.ts';
import type { SceneShown, SceneView } from './scene-view.ts';
import { cardLook } from './scene-timing.ts';

/** The pictures a scene's pack can show: the players' avatars and the beatmap's background. */
export interface ScenePictures {
  /** Of the view's media, which the view lets go of when it is destroyed. */
  readonly avatar: Picture | null;
  /** That of the second play; absent on a card of one. */
  readonly secondAvatar?: Picture | null;
  readonly background: Texture | null;
}

/** A pack of a scene: one whose manifest has its `scene`. */
export interface ScenePackSource extends PackSource {
  readonly manifest: StylePackManifest & { scene: SceneTiming };
}

export interface ScenePackViewInit {
  readonly pack: Readonly<ScenePackSource>;
  readonly options: OptionValues;
  readonly theme: Readonly<ComponentTheme>;
  readonly data: SceneData;
  /** The second play, for a card of two. */
  readonly second?: SceneData | undefined;
  readonly images: ScenePictures;
  /** Where the library's files come from; the window's media unless a test gives its own. */
  readonly media?: AssetMedia;
  /** The key of the clip's look: the frames of its framed pictures are listed under it. */
  readonly siteKey?: string | undefined;
  /** The skin whose mod icons the card draws; absent: text badges. */
  readonly skinId?: string | undefined;
  /** The board the card ranks the play among; absent: the global one. */
  readonly board?: Readonly<BoardQuery> | undefined;
  /** The mods the card leaves out of what it reads of the play (`SceneClip.hiddenMods`). */
  readonly hiddenMods?: readonly string[] | undefined;
  /** Where the icons come from (the window's by default). */
  readonly modIcons?: ModIconStore | undefined;
}

/** The values of a pack that list mods: the ones a skin's icons are for. */
const MOD_VALUES: readonly string[] = [
  'play.modList',
  'play.modBadges',
  'play.hasModIcons',
  'online.topPlays.mods',
];

/**
 * What a frame of a scene's pack reads at one moment of its clock: the scene's values with the
 * clock's time and length, the time, and the scene's events. Fills the scope of the renderer
 * (`values` is changed: it holds the clock's two values).
 */
export function sceneFill(
  values: Map<string, Value>,
  clock: SceneClock,
): (scope: FrameScope) => void {
  return (scope) => {
    values.set('scene.time', clock.time);
    values.set('scene.length', clock.length);
    scope.values = values;
    scope.time = clock.time;
    scope.play = scenePlayData(clock);
  };
}

export class ScenePackView implements SceneView {
  readonly display = new Container();
  private readonly card = new Container();
  /** The size the pack is drawn at, reference pixels. */
  private readonly box: { readonly width: number; readonly height: number };
  private readonly renderer: PackRenderer;
  private readonly timing: ResolvedSceneTiming;
  private readonly data: { readonly first: SceneData; readonly second: SceneData | null };
  private readonly first: CardPlay;
  /** Null on a card of one play, and where the second play is not known. */
  private readonly second: CardPlay | null;
  /** The sides of the plays by the card's own option; null on a card of one play. */
  private readonly sides: readonly [PlayNumber, PlayNumber] | null;
  /** The values of the card drawn: the plays have them. */
  private readonly own: ShownValues;
  private readonly images: ScenePictures;
  /** The skin of the mod icons, when the card chose one and its pack lists mods. */
  private readonly skinId: string | null;
  private readonly modIcons: ModIconStore;
  /** Lets go of the skin's icons, which the store keeps while this view draws from them. */
  private readonly releaseSkin: (() => void) | null;
  private readonly stopIcons: (() => void) | null;
  /** What the skin was known to have when the values were made: `null` while it loaded. */
  private iconsSeen: boolean | null = null;
  private readonly media: AssetMedia;
  /** The library's files and the website's pictures the pack shows, by key: held until the view is destroyed. */
  private readonly held = new Map<string, Picture>();
  /** The clip being drawn: an animation keeps the frame it shows for each clip. */
  private clip = '';
  /** Frame pixels per pixel of the pack. */
  private frameScale = 1;

  /** Takes this view's framed pictures out of the list of frames (see `framed-sites.ts`). */
  private unlisted: (() => void) | null = null;

  constructor({
    pack,
    options,
    theme,
    data,
    second,
    images,
    media,
    siteKey,
    skinId,
    hiddenMods,
    board,
    modIcons,
  }: ScenePackViewInit) {
    this.media = media ?? windowAssetMedia();
    this.modIcons = modIcons ?? windowModIcons();
    this.timing = sceneTimingOf(pack.manifest, paramValues(pack.manifest, options, theme));
    this.data = { first: data, second: second ?? null };
    this.own = new ShownValues({
      player: data.player.overrides,
      secondPlayer: second?.player.overrides,
      topPlays: data.topPlays,
    });
    this.images = images;
    for (const avatar of [images.avatar, images.secondAvatar ?? null]) {
      if (avatar !== null) this.held.set(avatar.key, avatar);
    }
    this.renderer = new PackRenderer({
      pack,
      options,
      theme,
      pictures: (ref, time) => this.pictureOf(ref, images, time),
      onReady: () => {},
    });
    this.skinId =
      skinId !== undefined && this.renderer.program.values.some((v) => MOD_VALUES.includes(v))
        ? skinId
        : null;
    this.releaseSkin = this.skinId === null ? null : this.modIcons.hold(this.skinId);
    // The icons arriving draw again, also while paused (the values are made again with them).
    this.stopIcons =
      this.skinId === null ? null : this.modIcons.subscribe(() => this.media.announce());
    this.iconsSeen = this.skinId === null ? null : this.modIcons.hasIcons(this.skinId);
    const read: CardRead = {
      board: board ?? DEFAULT_BOARD_QUERY,
      hiddenMods: hiddenMods ?? [],
      modIcons: () => (this.skinId === null ? null : this.modIcons.lookup(this.skinId)),
      hasBackground: images.background !== null,
      media: this.media,
    };
    this.first = new CardPlay(data, images.avatar, read);
    this.second =
      second === undefined ? null : new CardPlay(second, images.secondAvatar ?? null, read);
    this.sides = pack.manifest.plays === 2 ? sidesOf({ options }) : null;
    this.box = { width: pack.manifest.box.width, height: pack.manifest.box.height };
    this.renderer.resize(this.box.width, this.box.height);
    if (siteKey !== undefined) {
      this.unlisted = registerFramedSites(siteKey, () =>
        framedSitesOf(this.renderer.nodes, this.box),
      );
    }
    this.card.addChild(this.renderer.display);
    this.display.addChild(this.card);
  }

  /**
   * The pictures of the scene: the avatar, the beatmap's background and the library's files. A
   * file that is not loaded (yet), or that the library lacks, draws nothing; the preview draws
   * again when it is there. An animation shows the frame of the card's time.
   */
  private pictureOf(ref: ImageRef, images: ScenePictures, time: number): DrawablePicture | null {
    if (ref.source === 'modIcon') return this.modIcons.picture(ref);
    let texture: Texture | null = null;
    if (ref.source === 'avatar') texture = this.avatarOf(ref)?.textureAt(time, this.clip) ?? null;
    else if (ref.source === 'beatmap') texture = images.background;
    else if (ref.source === 'library' || ref.source === 'picture' || ref.source === 'flag') {
      // The library's files by hash, the website's downloaded pictures by hash (a cover, a badge,
      // a beatmap's card cover) and the flags: all are held until the view is destroyed.
      let key = ref.source === 'picture' ? pictureKey(ref.id) : ref.id;
      if (ref.source === 'flag') key = flagKey(ref.id);
      let picture = this.held.get(key);
      if (picture === undefined) {
        picture = this.media.use(key);
        this.held.set(key, picture);
      }
      texture = picture.textureAt(time, this.clip);
    }
    return texture === null ? null : { texture, slice: null };
  }

  /** The avatar of the player `ref` names by their id. */
  private avatarOf(ref: ImageRef): Picture | null {
    const second = this.data.second?.player.online?.userId;
    return second !== undefined && ref.id === String(second)
      ? (this.images.secondAvatar ?? null)
      : this.images.avatar;
  }

  /** What the style reads at the moment `shown` tells: of the play, and of two by their sides. */
  private valuesAt({
    live,
    sides,
  }: Readonly<Pick<SceneShown, 'live' | 'sides'>>): Map<string, Value> {
    if (this.sides === null) return this.first.at(live);
    const shown =
      sides ?? this.sides.map((play) => ({ play, live: null, shown: undefined }) as const);
    const values = this.first.at(shown.find(({ play }) => play === 1)?.live ?? null);
    (['left', 'right'] as const).forEach((side, index) => {
      const { play, live: moment, shown: compared } = shown[index]!;
      const own = play === 1 ? this.first : this.second;
      if (own !== null) setSidedValues(values, side, own.at(moment), own.compared(compared));
    });
    return values;
  }

  /** Resolves once the pack's own pictures and fonts have loaded. */
  get ready(): Promise<void> {
    return this.renderer.ready;
  }

  async loadPictures(): Promise<void> {
    const { settle, natural, out } = this.timing;
    // A frame takes the pictures it draws: at rest and right before the exit a card has drawn all.
    for (const at of [settle, natural - out]) this.update(at, natural);
    await Promise.all(
      [...this.held.values()].map(async (picture) => {
        await picture.loaded;
        // Drawn for no clip: every clip draws it until the frame of its own time is decoded.
        await picture.prepare(0).then(
          () => picture.textureAt(0),
          () => null,
        );
      }),
    );
  }

  layout(frame: { width: number; height: number }): void {
    this.frameScale = Math.min(frame.width / this.box.width, frame.height / this.box.height);
    this.card.pivot.set(this.box.width / 2, this.box.height / 2);
    this.card.position.set(frame.width / 2, frame.height / 2);
    this.renderer.layout(this.frameScale);
  }

  update(
    sceneTime: number,
    duration: number,
    { live, sides, finalTag, own, clip = '', timedLength = duration }: Readonly<SceneShown> = {
      live: null,
      finalTag: false,
    },
  ): void {
    this.clip = clip;
    if (this.own.take(own)) {
      this.first.show(sceneDataForCard(this.data.first, this.own.values));
      if (this.data.second !== null) {
        this.second!.show(sceneDataForSecond(this.data.second, this.own.values));
      }
    }
    // A skin's icons that were not loaded when the values were made are in them from the frame
    // after they are (and the values are made again only then).
    const icons = this.skinId === null ? null : this.modIcons.hasIcons(this.skinId);
    if (icons !== this.iconsSeen) {
      this.iconsSeen = icons;
      this.first.renew();
      this.second?.renew();
    }
    const values = this.valuesAt({ live, sides });
    values.set('scene.finalTag', finalTag);
    const clock = sceneClock(this.timing, sceneTime, timedLength);
    const fadeMs = this.timing.fade ? this.timing.out : 0;
    const look = cardLook({ inMs: this.timing.in, outMs: fadeMs }, sceneTime, duration);
    this.card.alpha = look.alpha;
    this.card.scale.set(this.frameScale * look.scale);
    this.renderer.frame(sceneFill(values, clock), sceneTime);
  }

  failure(): PackFailure | null {
    return this.renderer.failure;
  }

  destroy(): void {
    this.unlisted?.();
    this.stopIcons?.();
    this.releaseSkin?.();
    this.renderer.destroy();
    this.display.destroy({ children: true });
    if (this.images.background !== null) destroyImageTexture(this.images.background);
    for (const picture of this.held.values()) this.media.release(picture);
    this.held.clear();
  }
}

/** The picture at `url` as the window's media has it, once loaded; null when it cannot be shown. */
async function loadPicture(media: AssetMedia, url: string | null): Promise<Picture | null> {
  if (url === null) return null;
  const picture = media.use(pictureKeyOfUrl(url));
  await picture.loaded;
  if (picture.status === 'ready') return picture;
  console.warn(`A scene picture was not loaded: ${url}`, picture.problem);
  media.release(picture);
  return null;
}

/**
 * Loads the pictures a scene needs and the pack's own, and creates its view. `images` are the
 * library's addresses of the avatar and of the beatmap's background (null where there is none).
 */
export async function createScenePackView(
  init: Omit<ScenePackViewInit, 'images'>,
  images: {
    readonly avatar: string | null;
    readonly secondAvatar?: string | null | undefined;
    readonly background: string | null;
  },
): Promise<ScenePackView> {
  const media = init.media ?? windowAssetMedia();
  const [avatar, secondAvatar, background, fonts] = await Promise.allSettled([
    loadPicture(media, images.avatar),
    loadPicture(media, images.secondAvatar ?? null),
    loadTexture(images.background),
    loadHudFont(),
  ]);
  const loaded: ScenePictures = {
    avatar: avatar.status === 'fulfilled' ? avatar.value : null,
    secondAvatar: secondAvatar.status === 'fulfilled' ? secondAvatar.value : null,
    background: background.status === 'fulfilled' ? background.value : null,
  };
  const release = (): void => {
    for (const picture of [loaded.avatar, loaded.secondAvatar]) {
      if (picture != null) media.release(picture);
    }
    if (loaded.background !== null) destroyImageTexture(loaded.background);
  };
  if (fonts.status === 'rejected') {
    release();
    throw fonts.reason;
  }
  let view: ScenePackView;
  try {
    view = new ScenePackView({ ...init, images: loaded });
  } catch (error) {
    release();
    throw error;
  }
  try {
    await view.ready;
  } catch (error) {
    view.destroy();
    throw error;
  }
  return view;
}
