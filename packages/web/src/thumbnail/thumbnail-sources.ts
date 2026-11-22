/**
 * What a thumbnail workspace reads for its canvas: the data of the thumbnail's source (the
 * project's own play, or a replay or beatmap of the library with the website ids its `.osu`
 * gives, and for a replay what the website tells of it) and the pictures it shows (the
 * background, the avatar, the files of the asset folder).
 * Each is read once and again only when it changes, or after it failed when asked to; the
 * pictures the thumbnail no longer shows are let go of. An export waits for all of it, so that
 * it draws what a later one would.
 */

import { jobAssetHashes, thumbnailAssetHashes } from '@ord/core';
import type { BeatmapIds, ThumbnailDesign, ThumbnailSource } from '@ord/core';
import type { LibraryIndex } from '../library/library-index.ts';
import { describeError } from '../messages.ts';
import { DifficultyLoader } from '../library/difficulty-loader.ts';
import type { ToastKind } from '../messages.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { PictureCache, assetPictureUrl } from './pictures.ts';
import type { ThumbnailPictures } from './render.ts';
import { loadReplayOnline } from './replay-online.ts';
import { librarySourceData, readLibrary, sourceDifficulty, sourceReplay } from './source-data.ts';
import type { SourceData } from './source-data.ts';

export interface SourcesConfig {
  /** The data of the project's own play. */
  projectData(): Promise<SourceData>;
  /** The name of the skin the video is drawn with. */
  skinName(): Promise<string>;
  toast(message: string, kind?: ToastKind): void;
  /** Data or a picture arrived (or failed to). */
  changed(): void;
}

/** The source shown: its key, and whether its data is being read, read, or failed to be. */
type Shown =
  | { readonly key: string; readonly state: 'reading' | 'failed' }
  | { readonly key: string; readonly state: 'ready'; readonly data: SourceData };

export class ThumbnailSources {
  private readonly config: SourcesConfig;
  private shown: Shown = { key: '', state: 'failed' };
  private readonly cache = new PictureCache();
  private readonly difficulties = new DifficultyLoader();
  private background: ImageBitmap | null = null;
  private avatar: ImageBitmap | null = null;
  private readonly assets = new Map<string, ImageBitmap>();
  /** The pictures the thumbnail shows now, by URL. */
  private wanted = new Set<string>();
  private readonly pending = new Set<Promise<unknown>>();
  private index: Promise<LibraryIndex> | null = null;

  constructor(config: SourcesConfig) {
    this.config = config;
  }

  /** The data read; null while it is read or when it could not be. */
  get data(): SourceData | null {
    return this.shown.state === 'ready' ? this.shown.data : null;
  }

  /** Whether the data could not be read (`retry` reads it again). */
  get failed(): boolean {
    return this.shown.state === 'failed' && this.shown.key !== '';
  }

  /** What the source is, in words, or that it is being read or failed to be. */
  get label(): string {
    if (this.shown.state === 'ready') return this.shown.data.label;
    return this.shown.state === 'reading' ? 'Reading the data…' : 'The data could not be read';
  }

  pictures(): ThumbnailPictures {
    return { background: this.background, avatar: this.avatar, assets: this.assets };
  }

  /** The library's beatmaps and replays, read once (again after a failure). */
  readIndex(): Promise<LibraryIndex> {
    this.index ??= readLibrary().catch((error: unknown) => {
      this.index = null;
      throw error;
    });
    return this.index;
  }

  /** Reads what `source` and `design` show and is not read yet. */
  follow(source: ThumbnailSource, design: Readonly<ThumbnailDesign>): void {
    const key = JSON.stringify(source);
    if (key !== this.shown.key) this.track(this.readSource(source, key));
    this.readAssets(design);
  }

  /** Reads the data again on the next `follow` when it failed. */
  retry(): void {
    if (this.shown.state === 'failed') this.shown = { key: '', state: 'failed' };
  }

  /** Resolves once everything being read is read. */
  async ready(): Promise<void> {
    while (this.pending.size > 0) await Promise.allSettled([...this.pending]);
  }

  private track(work: Promise<unknown>): void {
    this.pending.add(work);
    void work.finally(() => this.pending.delete(work));
  }

  private async dataOf(source: ThumbnailSource): Promise<SourceData> {
    if (source.kind === 'project') return this.config.projectData();
    const [index, skin] = await Promise.all([this.readIndex(), this.config.skinName()]);
    const difficulty = sourceDifficulty(index, source);
    const ids = difficulty == null ? null : await this.idsOf(difficulty.setId, difficulty.info);
    // Asked of the website once the replay is chosen (this runs when the source changes).
    const replay = source.kind === 'replay' ? sourceReplay(index, source) : undefined;
    const md5 = replay?.info.beatmapMd5 ?? null;
    const online =
      replay === undefined || md5 === null
        ? null
        : await loadReplayOnline(replay.info, md5, ids?.beatmapId ?? null);
    const data = librarySourceData(index, source, skin, ids, online);
    if (data !== null) return data;
    this.config.toast(
      'That replay or beatmap is no longer in the library: this project’s replay is shown.',
      'warning',
    );
    return this.config.projectData();
  }

  /** The website ids the `.osu` of a difficulty of the library gives; null when not read. */
  private async idsOf(setId: string, info: { filename: string }): Promise<BeatmapIds | null> {
    const parsed = await this.difficulties.load(setId, info.filename).catch(() => null);
    return parsed === null ? null : parsed.metadata;
  }

  private async readSource(source: ThumbnailSource, key: string): Promise<void> {
    this.shown = { key, state: 'reading' };
    // The pictures of the source before are not drawn while this one's are read.
    this.background = null;
    this.avatar = null;
    let data: SourceData | null = null;
    try {
      data = await this.dataOf(source);
    } catch (error) {
      console.error(error);
      this.config.toast(`The thumbnail’s data could not be read: ${describeError(error)}`, 'error');
    }
    if (this.shown.key !== key) return;
    if (data === null) {
      this.shown = { key, state: 'failed' };
      this.config.changed();
      return;
    }
    const urls = [data.backgroundUrl, data.avatarUrl].filter((url) => url !== null);
    for (const url of urls) this.wanted.add(url);
    const [background, avatar] = await Promise.all([
      data.backgroundUrl === null ? null : this.cache.get(data.backgroundUrl),
      data.avatarUrl === null ? null : this.cache.get(data.avatarUrl),
    ]);
    if (this.shown.key !== key) return;
    this.shown = { key, state: 'ready', data };
    this.background = background;
    this.avatar = avatar;
    this.config.changed();
  }

  /** Reads the files of the asset folder `design` shows, and lets go of those it does not. */
  private readAssets(design: Readonly<ThumbnailDesign>): void {
    // The layers' pictures and the files the style's options name (a custom background).
    const hashes = [
      ...new Set([
        ...thumbnailAssetHashes(design),
        ...jobAssetHashes({ thumb: design }, currentStyles()),
      ]),
    ];
    const data = this.data;
    this.wanted = new Set(
      [data?.backgroundUrl ?? null, data?.avatarUrl ?? null, ...hashes.map(assetPictureUrl)].filter(
        (url) => url !== null,
      ),
    );
    if (this.shown.state === 'reading') {
      // The source's pictures are being read: kept until they are.
      for (const url of this.cache.urls()) {
        if (!url.startsWith('ord://asset/')) this.wanted.add(url);
      }
    }
    for (const sha256 of [...this.assets.keys()]) {
      if (!hashes.includes(sha256)) this.assets.delete(sha256);
    }
    this.cache.keepOnly(this.wanted);
    for (const sha256 of hashes) {
      if (this.assets.has(sha256)) continue;
      this.track(
        this.cache.get(assetPictureUrl(sha256)).then((picture) => {
          if (picture === null || !this.wanted.has(assetPictureUrl(sha256))) return;
          if (this.assets.get(sha256) === picture) return;
          this.assets.set(sha256, picture);
          this.config.changed();
        }),
      );
    }
  }

  dispose(): void {
    this.shown = { key: '', state: 'failed' };
    this.background = null;
    this.avatar = null;
    this.assets.clear();
    this.cache.dispose();
    this.difficulties.stop();
  }
}
