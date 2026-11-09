/**
 * The website's profile pictures: `https://a.ppy.sh/` and then printable characters only. The
 * host is then exactly the image host (no user name, password or port can come before the
 * path), and no white space or control character can make the address read otherwise. Pictures
 * are downloaded from that host alone (`osuApi.avatars`): an address elsewhere in an answer is
 * never fetched.
 */
const AVATAR_URL = /^https:\/\/a\.ppy\.sh\/[\x21-\x7e]{0,2000}$/;

/** Whether `url` is the address of a profile picture on the website's image host. */
export function isAvatarUrl(url: string): boolean {
  return AVATAR_URL.test(url);
}
