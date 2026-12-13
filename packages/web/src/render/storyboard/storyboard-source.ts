/**
 * A beatmap's storyboard ready to draw: the decoded storyboard of the difficulty and its set's
 * `.osb`, and the pictures it names, read from the set's files. A set without an `.osb` (one
 * imported before storyboards were kept) simply has the storyboard of the `.osu` alone. A
 * storyboard that asks for the skin's pictures (`UseSkinSprites`) looks each one up in the skin
 * of the clip that draws it first (`pictures`).
 */

import {
  DEFAULT_SKIN_ID,
  decodeStoryboard,
  hasEpilepsyWarning,
  storyboardContents,
  storyboardFileName,
  storyboardReplacesBackground,
} from '@ord/core';
import type {
  Beatmap,
  BeatmapSetManifest,
  SkinManifest,
  Storyboard,
  StoryboardContents,
} from '@ord/core';
import { beatmapSetFileUrlByName } from '../../library/files.ts';
import { findStoryboardPicture, loadSkinManifests } from '../../skin/index.ts';
import { StoryboardTextures } from './storyboard-textures.ts';
import type { StoryboardPictures as ViewPictures } from './storyboard-view.ts';
import type { StoryboardPictureUrl } from './storyboard-textures.ts';

/** The skin a storyboard clip looks its pictures up in first, as its layer of the plan gives it. */
export interface StoryboardSkin {
  readonly skinId: string;
  readonly ignoreBeatmapSkin: boolean;
}

/** The manifests of a skin and of the built-in skin behind it (null: the skin is that one). */
export type SkinManifestLoader = (skinId: string) => Promise<[SkinManifest, SkinManifest | null]>;

/**
 * The pictures of a storyboard as one clip draws them: `name` is what `textures` holds a picture
 * by (the path itself without a skin), `texture` the picture once it is loaded.
 */
export interface StoryboardPictures extends ViewPictures {
  name(path: string): string;
}

/**
 * What starts the name a picture looked up in a skin is held by: a character no file name has,
 * the skin's place in the list of those asked for, and the character again. Folding a name leaves
 * it as it is.
 */
const SKINNED = '\u0001';

export interface StoryboardSource {
  readonly storyboard: Storyboard;
  /** What it holds for the clips: pictures behind and in front of the objects, and samples. */
  readonly contents: StoryboardContents;
  /** Every picture any clip draws, those of each skin held apart (see `pictures`), under one budget. */
  readonly textures: StoryboardTextures;
  /** The pictures as a clip with `skin` draws them; null: the beatmap's files alone, as without `UseSkinSprites`. */
  pictures(skin: StoryboardSkin | null): StoryboardPictures;
  /** Whether the storyboard draws the beatmap's background picture itself (its clip then stands on black over the whole frame). */
  readonly replacesBackground: boolean;
  /** Whether the beatmap asks for the flashing lights warning. */
  readonly flashingLights: boolean;
}

/**
 * The storyboard of a difficulty; null when it has nothing to draw or play. Never rejects: a
 * storyboard that cannot be read is no storyboard (the play goes on without it).
 */
export async function loadStoryboardSource(input: {
  readonly osuText: string;
  readonly parsed: Beatmap;
  readonly manifest: BeatmapSetManifest;
  readonly fetchText: (url: string) => Promise<string>;
  /** Reads a skin's files; the library's by default. */
  readonly skinManifests?: SkinManifestLoader;
}): Promise<StoryboardSource | null> {
  const { parsed, manifest } = input;
  try {
    const osbName = storyboardFileName({
      artist: parsed.metadata.artist,
      title: parsed.metadata.title,
      creator: parsed.metadata.creator,
      audioFilename: parsed.general.audioFilename,
    });
    const osbUrl = beatmapSetFileUrlByName(manifest, osbName);
    const osb = osbUrl === null ? null : await input.fetchText(osbUrl).catch(() => null);
    const storyboard = decodeStoryboard(input.osuText, osb);
    const contents = storyboardContents(storyboard);
    if (!contents.back && !contents.front && contents.samples.length === 0) return null;
    const plain = (path: string) => beatmapSetFileUrlByName(manifest, path);
    const skins = new SkinPictures(
      manifest,
      input.skinManifests ?? ((skinId) => loadSkinManifests(skinId, DEFAULT_SKIN_ID)),
    );
    const textures = new StoryboardTextures((key) =>
      key.startsWith(SKINNED) ? skins.locate(key) : plain(key),
    );
    return {
      storyboard,
      contents,
      textures,
      pictures: (skin) => {
        if (skin === null)
          return { name: (path) => path, texture: (path) => textures.texture(path) };
        const prefix = `${SKINNED}${skins.indexOf(skin)}${SKINNED}`;
        // Folded first: a leading `./` is dropped only at the start of a key.
        const name = (path: string) => prefix + path.replace(/^(?:\.[\\/])+/, '');
        return { name, texture: (path) => textures.texture(name(path)) };
      },
      flashingLights: hasEpilepsyWarning(input.osuText),
      replacesBackground: storyboardReplacesBackground(
        storyboard,
        parsed.events.background?.filename,
      ),
    };
  } catch (error) {
    console.error(error);
    return null;
  }
}

/** The skins the clips of one storyboard look pictures up in, each read once, and where a picture of one is. */
class SkinPictures {
  private readonly skins: StoryboardSkin[] = [];
  /** By skin: one read whether the clips ignore the beatmap skin or not. */
  private readonly manifests = new Map<string, Promise<readonly SkinManifest[] | null>>();

  private readonly beatmap: BeatmapSetManifest;
  private readonly load: SkinManifestLoader;

  constructor(beatmap: BeatmapSetManifest, load: SkinManifestLoader) {
    this.beatmap = beatmap;
    this.load = load;
  }

  /** The place of `skin` in the list, added when it is not there yet. */
  indexOf(skin: StoryboardSkin): number {
    const found = this.skins.findIndex(
      (each) => each.skinId === skin.skinId && each.ignoreBeatmapSkin === skin.ignoreBeatmapSkin,
    );
    if (found >= 0) return found;
    this.skins.push({ skinId: skin.skinId, ignoreBeatmapSkin: skin.ignoreBeatmapSkin });
    return this.skins.length - 1;
  }

  /**
   * Where the picture a skinned name stands for is: in the beatmap's folder or the skins, else the
   * beatmap's own file; a skin that cannot be read is passed over (told on the console, and read again next time).
   */
  async locate(key: string): Promise<StoryboardPictureUrl | null> {
    const end = key.indexOf(SKINNED, SKINNED.length);
    const index = Number(key.slice(SKINNED.length, end));
    const path = key.slice(end + SKINNED.length);
    const skin = this.skins[index];
    const manifests = skin === undefined ? null : await this.manifestsOf(skin.skinId);
    const found =
      skin === undefined || manifests === null
        ? null
        : findStoryboardPicture(skin.ignoreBeatmapSkin ? null : this.beatmap, manifests, path);
    return found ?? beatmapSetFileUrlByName(this.beatmap, path);
  }

  private manifestsOf(skinId: string): Promise<readonly SkinManifest[] | null> {
    let loading = this.manifests.get(skinId);
    if (loading === undefined) {
      loading = this.load(skinId).then(
        ([selected, fallback]) => (fallback === null ? [selected] : [selected, fallback]),
        (error: unknown) => {
          console.error(error);
          // Read again when next asked: a passing error leaves the skin's pictures to later loads.
          this.manifests.delete(skinId);
          return null;
        },
      );
      this.manifests.set(skinId, loading);
    }
    return loading;
  }
}
