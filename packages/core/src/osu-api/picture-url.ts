/**
 * The pictures the application downloads from the osu! website, and only those: profile
 * pictures (`https://a.ppy.sh/`), and under `https://assets.ppy.sh/` the profile covers, the
 * badges and the beatmaps' card covers. An address is accepted when its host is exactly one of
 * the two image hosts (no user name, password or port can come before the path), its path starts
 * with one of the known folders, and it holds printable characters only (no white space or
 * control character can make the address read otherwise). `osuApi.pictures` downloads from
 * those alone: an address elsewhere in an answer is never fetched.
 */

/** What a picture of the website is, which sets how large it may be. */
export type WebsitePictureKind = 'avatar' | 'cover' | 'badge' | 'beatmapCover';

/** The rest of an address after its folder: printable characters, and no way out of the folder (and no `%00` or `%25`, which a second decoding could turn into one). */
const REST = String.raw`(?!.*(?:\.\.|\\|%00|%25|%2[eEfF]|%5[cC]))[\x21-\x7e]{0,2000}`;

/** The folders of the image hosts, with what lives in each. */
const FOLDERS: readonly { kind: WebsitePictureKind; pattern: RegExp }[] = [
  { kind: 'avatar', pattern: new RegExp(`^https://a\\.ppy\\.sh/${REST}$`) },
  {
    kind: 'cover',
    pattern: new RegExp(
      `^https://assets\\.ppy\\.sh/user-(?:cover-presets|profile-covers)/${REST}$`,
    ),
  },
  { kind: 'badge', pattern: new RegExp(`^https://assets\\.ppy\\.sh/profile-badges/${REST}$`) },
  {
    kind: 'beatmapCover',
    pattern: new RegExp(`^https://assets\\.ppy\\.sh/beatmaps/\\d{1,12}/covers/${REST}$`),
  },
];

/**
 * What the picture at `url` is, when it is one of the website's pictures the application
 * downloads; null for any other address.
 */
export function websitePictureKind(url: string): WebsitePictureKind | null {
  for (const { kind, pattern } of FOLDERS) if (pattern.test(url)) return kind;
  return null;
}

/** Whether `url` is the address of a picture the application downloads from the website. */
export function isWebsitePictureUrl(url: string): boolean {
  return websitePictureKind(url) !== null;
}

/**
 * Most bytes a downloaded picture may have: 2 MB (the website's are a few hundred kilobytes at
 * most), and 4 MB for a profile cover, which can be a 2,400 × 640 photograph.
 */
export function websitePictureMaxBytes(kind: WebsitePictureKind): number {
  return kind === 'cover' ? 4 * 1024 * 1024 : 2 * 1024 * 1024;
}
