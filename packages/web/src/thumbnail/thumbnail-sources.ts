/** The data and the pictures a thumbnail is drawn from; an export waits for all of it (`ready`). */

import { boardQueryKey, boardQueryOf, jobAssetHashes, thumbnailAssetHashes } from '@ord/core';
import type { BoardQuery, ThumbnailDesign } from '@ord/core';
import type { ThumbnailLack } from '../export-ui/youtube-row.ts';
import { describeError } from '../messages.ts';
import type { ToastKind } from '../messages.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { PictureCache, assetPictureUrl } from './pictures.ts';
import type { ThumbnailPictures } from './render.ts';
import { shownPictures } from './shown-pictures.ts';
import type { ShownPictures } from './shown-pictures.ts';
import type { SourceData } from './source-data.ts';

/** How what is told of a `ThumbnailLack` begins, or all of it. */
export const DATA_UNREAD = 'The thumbnail’s data could not be read:';
export const PICTURE_UNREAD =
  'A picture of the thumbnail could not be read: the thumbnail was drawn without it.';

export interface SourcesConfig {
  /** The data of the project's own play, with the place on the board `query` names. */
  projectData(query: Readonly<BoardQuery>): Promise<SourceData>;
  /** Data that was `partial` is made again when it is next asked for. */
  retry?(): void;
  toast(message: string, kind?: ToastKind): void;
  /** Data or a picture arrived (or failed to). */
  changed(): void;
  /** Another one once the website has told something new, which the data is read again for. */
  version?(): number;
}

/** The data shown: whether it is being read, read, or failed to be (key '' before the first read). */
type Shown =
  | { readonly key: string; readonly state: 'reading' | 'failed' }
  | { readonly key: string; readonly state: 'ready'; readonly data: SourceData };

/** What the data is of: the project's own play, with the place on the thumbnail's own board. */
function dataKeyOf(query: Readonly<BoardQuery>): string {
  return `project|${boardQueryKey(query)}`;
}

/** The board the thumbnail ranks the play among: its own Data. */
function boardOf(design: Readonly<ThumbnailDesign>): BoardQuery {
  return boardQueryOf(currentStyles(), {
    type: 'thumbnail',
    styleId: design.styleId,
    options: design.options,
  });
}

export class ThumbnailSources {
  private readonly config: SourcesConfig;
  private shown: Shown = { key: '', state: 'failed' };
  /** The read under way: an earlier one that ends after it is not shown. */
  private reading = 0;
  private readVersion: number | undefined;
  /** Data that is shown but `partial` is read again at the next `follow`. */
  private rereads = false;
  private readonly cache = new PictureCache();
  private background: ImageBitmap | null = null;
  private avatar: ImageBitmap | null = null;
  private readonly assets = new Map<string, ImageBitmap>();
  private drawn: ShownPictures = { background: false, avatar: false, hashes: new Set() };
  /** The pictures the thumbnail shows now, by URL. */
  private wanted = new Set<string>();
  private readonly pending = new Set<Promise<unknown>>();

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

  /** What of the data and the pictures the thumbnail draws could not be read (once `ready`). */
  get lacking(): ThumbnailLack | null {
    const { data } = this;
    if (data === null || data.partial === true) return 'values';
    const pictures =
      (!this.drawn.background || data.backgroundUrl === null || this.background !== null) &&
      (!this.drawn.avatar || data.avatarUrl === null || this.avatar !== null) &&
      [...this.drawn.hashes].every((sha256) => this.assets.has(sha256));
    return pictures ? null : 'pictures';
  }

  /** What the source is, in words, or that it is being read or failed to be. */
  get label(): string {
    if (this.shown.state === 'ready') return this.shown.data.label;
    return this.shown.state === 'reading' ? 'Reading the data…' : 'The data could not be read';
  }

  pictures(): ThumbnailPictures {
    return { background: this.background, avatar: this.avatar, assets: this.assets };
  }

  /** Reads what `design` shows and is not read yet. */
  follow(design: Readonly<ThumbnailDesign>): void {
    this.drawn = shownPictures(design);
    // Another board (the Data tab changed) reads the place again.
    const query = boardOf(design);
    const version = this.config.version?.();
    if (this.shown.key !== dataKeyOf(query)) this.track(this.readData(query));
    else if ((this.rereads || version !== this.readVersion) && this.shown.state !== 'failed') {
      this.track(this.readData(query, true));
    }
    this.rereads = false;
    this.readVersion = version;
    this.readAssets(design);
  }

  /** Has what could not be read, the data or pictures, read again from the next `follow` on. */
  retry(): void {
    this.cache.forgetUnread();
    const { data } = this;
    this.rereads = data?.partial === true;
    if (data === null || this.rereads) this.config.retry?.();
    if (data !== null && !this.rereads) this.track(this.readPictures(data));
    if (this.shown.state === 'failed') this.shown = { key: '', state: 'failed' };
  }

  /** Waits for what `design` shows, reads once more what could not be read, and tells what still lacks. */
  async readWhole(design: Readonly<ThumbnailDesign>): Promise<ThumbnailLack | null> {
    await this.ready();
    if (this.lacking !== null) {
      this.retry();
      this.follow(design);
      await this.ready();
    }
    return this.lacking;
  }

  /** Resolves once everything being read is read. */
  async ready(): Promise<void> {
    while (this.pending.size > 0) await Promise.allSettled([...this.pending]);
  }

  private track(work: Promise<unknown>): void {
    this.pending.add(work);
    void work.finally(() => this.pending.delete(work));
  }

  /** `again`: what is shown of the same board stays until the new data is in. */
  private async readData(query: Readonly<BoardQuery>, again = false): Promise<void> {
    const key = dataKeyOf(query);
    const read = ++this.reading;
    const stale = (): boolean => this.reading !== read || this.shown.key !== key;
    if (!again) {
      this.shown = { key, state: 'reading' };
      this.background = null;
      this.avatar = null;
    }
    let data: SourceData | null = null;
    try {
      data = await this.config.projectData(query);
    } catch (error) {
      console.error(error);
      this.config.toast(`${DATA_UNREAD} ${describeError(error)}`, 'error');
    }
    if (stale()) return;
    if (data === null) {
      if (this.shown.state === 'ready') return;
      this.shown = { key, state: 'failed' };
      this.config.changed();
      return;
    }
    const urls = [data.backgroundUrl, data.avatarUrl].filter((url) => url !== null);
    for (const url of urls) this.wanted.add(url);
    const [background, avatar] = await this.dataPictures(data);
    if (stale()) return;
    this.shown = { key, state: 'ready', data };
    this.background = background;
    this.avatar = avatar;
    this.config.changed();
  }

  private dataPictures(data: SourceData): Promise<[ImageBitmap | null, ImageBitmap | null]> {
    return Promise.all([
      data.backgroundUrl === null ? null : this.cache.get(data.backgroundUrl),
      data.avatarUrl === null ? null : this.cache.get(data.avatarUrl),
    ]);
  }

  private async readPictures(data: SourceData): Promise<void> {
    const [background, avatar] = await this.dataPictures(data);
    if (this.data !== data || (background === this.background && avatar === this.avatar)) return;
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
  }
}
