/**
 * The pictures a thumbnail shows, decoded once: the beatmap's background (`ord://` URLs of the
 * library), the player's avatar (the osu! website's, when the API gave it) and the files of the
 * asset folder (`ord://asset/<sha256>`). Each workspace keeps its own and lets go of (closes)
 * those its thumbnail no longer shows, so that decoded pictures never pile up.
 */

import { loadFittedBitmap } from '../render/skin-textures.ts';

/** Reads and decodes the picture at `url`; null when it cannot be. */
async function decode(url: string): Promise<ImageBitmap | null> {
  try {
    return (await loadFittedBitmap(url)).bitmap;
  } catch (error) {
    console.warn('A picture of the thumbnail could not be read.', error);
    return null;
  }
}

export class PictureCache {
  private readonly pictures = new Map<string, Promise<ImageBitmap | null>>();
  private readonly unread = new Set<string>();
  private readonly read: (url: string) => Promise<ImageBitmap | null>;
  private disposed = false;

  constructor(read: (url: string) => Promise<ImageBitmap | null> = decode) {
    this.read = read;
  }

  /** The picture at `url`, decoded (once); null when it cannot be read. */
  get(url: string): Promise<ImageBitmap | null> {
    const known = this.pictures.get(url);
    if (known !== undefined) return known;
    const picture: Promise<ImageBitmap | null> = this.read(url).then((bitmap) => {
      // Let go of while it was read, or the cache is gone: not kept.
      if (bitmap !== null && (this.disposed || this.pictures.get(url) !== picture)) {
        bitmap.close();
        return null;
      }
      if (bitmap === null && this.pictures.get(url) === picture) this.unread.add(url);
      return bitmap;
    });
    this.pictures.set(url, picture);
    return picture;
  }

  /** Lets the next `get` read again the pictures that could not be read. */
  forgetUnread(): void {
    for (const url of this.unread) this.pictures.delete(url);
    this.unread.clear();
  }

  /** Lets go of every picture but those at `urls` (closing them). */
  keepOnly(urls: ReadonlySet<string>): void {
    for (const [url, picture] of this.pictures) {
      if (urls.has(url)) continue;
      this.pictures.delete(url);
      this.unread.delete(url);
      void picture.then((bitmap) => bitmap?.close());
    }
  }

  /** The URLs of the pictures kept (or being read). */
  urls(): string[] {
    return [...this.pictures.keys()];
  }

  dispose(): void {
    this.disposed = true;
    this.keepOnly(new Set());
  }
}

/** The URL of a file of the asset folder. */
export function assetPictureUrl(sha256: string): string {
  return `ord://asset/${sha256}`;
}
