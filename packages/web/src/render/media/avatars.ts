/**
 * The players' profile pictures as the page reads them: downloaded by the main process from the
 * osu! website's image host (`osuApi.avatars`) and kept there by the SHA-256 of their bytes,
 * which is all the page knows of one.
 */

/** The address the page reads the picture `sha256` at. */
export function avatarPictureUrl(sha256: string): string {
  return `ord://avatar/${sha256}`;
}
