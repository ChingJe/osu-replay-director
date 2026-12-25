/**
 * The key of what a mix sounds like: a hash of its plan and of the bytes of the files the plan
 * plays from (the song and the samples, which the plan names by URL, and a file under a URL can
 * change), which names the sound and not the loudness it is to be brought to (the plan has no
 * target in it). The loudness measured for a mix is the same for any later mix with the same
 * key, so the preview keeps what it measured by the key, and the export uses what the preview
 * measured when the key is the same.
 */

import { isLinkKey } from '@ord/core';
import { linkVersion } from '../../assets/asset-catalogue.ts';
import { fetchBytes } from '../../fetch.ts';
import type { MixPlan } from './mix-types.ts';

/** What a file that cannot be read counts as: the same in the preview and in the export. */
const UNREADABLE = 'unreadable';

/** Files of the library are named by the hash of their bytes: they need no reading. A linked file's key is no hash of its bytes: it stands for the version the library knows of it. */
const BY_HASH = 'ord://asset/';

function hex(digest: ArrayBuffer): string {
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The digest of the bytes of each file `urls` names (a file that cannot be read counts as
 * unreadable). `cache` keeps what was read for the next call, by URL; `read` is how a file is
 * read.
 */
export async function sourceDigests(
  urls: Iterable<string>,
  cache: Map<string, Promise<string>> = new Map(),
  read: (url: string) => Promise<ArrayBuffer> = fetchBytes,
  versionOf: (key: string) => string | null = linkVersion,
): Promise<Map<string, string>> {
  const digests = new Map<string, string>();
  const wanted: string[] = [];
  for (const url of new Set(urls)) {
    if (!url.startsWith(BY_HASH)) wanted.push(url);
    else if (isLinkKey(url.slice(BY_HASH.length))) {
      // The key stays when the file behind it is relinked or its change accepted; the version does not.
      digests.set(url, `link:${versionOf(url.slice(BY_HASH.length)) ?? 'unknown'}`);
    }
  }
  await Promise.all(
    wanted.map(async (url) => {
      let digest = cache.get(url);
      if (digest === undefined) {
        // A file that cannot be read, or whose digest cannot be made, counts as unreadable.
        digest = read(url)
          .then((bytes) => crypto.subtle.digest('SHA-256', bytes))
          .then(hex)
          .catch(() => UNREADABLE);
        cache.set(url, digest);
      }
      digests.set(url, await digest);
    }),
  );
  return digests;
}

/**
 * The digests of the files `plan` plays from: the samples by their URL (the plan has them), and
 * the song, which the plan does not name, as `song` (its URL is not the same in the preview and
 * in the export; what is under it is).
 */
export async function mixSources(
  plan: MixPlan,
  songUrl: string | null,
  cache?: Map<string, Promise<string>>,
  read?: (url: string) => Promise<ArrayBuffer>,
): Promise<Map<string, string>> {
  const samples = [...new Set(plan.sounds.map((sound) => sound.sample))];
  const digests = await sourceDigests(
    songUrl === null ? samples : [songUrl, ...samples],
    cache,
    read,
  );
  if (songUrl !== null) {
    digests.set(SONG, digests.get(songUrl)!);
    if (!samples.includes(songUrl)) digests.delete(songUrl);
  }
  return digests;
}

/**
 * Counted up whenever the same plan and files begin to sound otherwise (how a file is decoded or
 * its packets are placed): projects keep the key with the loudness measured.
 */
const MIX_VERSION = 4;

/** The name of the song among the files a mix plays from. */
const SONG = 'song';

/** The hex SHA-256 of the plan, as the plan's JSON text says it, with the digests of the files it plays from and the version of the mixing. */
export async function mixKey(
  plan: MixPlan,
  sources: ReadonlyMap<string, string> = new Map(),
): Promise<string> {
  const files = [...sources].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const bytes = new TextEncoder().encode(JSON.stringify([plan, files, MIX_VERSION]));
  return hex(await crypto.subtle.digest('SHA-256', bytes));
}
