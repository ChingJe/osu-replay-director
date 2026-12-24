// What earlier look-ups of players on the osu! website would have left in the app's API cache.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { OsuUser } from '@ord/core';
import type { LaunchedApp } from './launch.ts';
import { calendarNow } from './timing.ts';

const sha256 = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');

const folderOf = (launched: LaunchedApp): string => path.join(launched.tempDir, 'cache', 'osu-api');

/** An invented player's profile. */
export function inventedUser(
  userId: number,
  username: string,
  patch: Partial<OsuUser> = {},
): OsuUser {
  return {
    userId,
    username,
    countryCode: 'NO',
    avatarUrl: null,
    globalRank: 1234,
    countryRank: 56,
    pp: 4321,
    accuracy: 0.9876,
    playCount: 12_345,
    playTimeSeconds: 678 * 3600,
    level: 100.5,
    badges: 0,
    badgeList: [],
    coverUrl: null,
    countryName: 'Norway',
    monthlyPlayCounts: [],
    fetchedAt: 0,
    ...patch,
  };
}

/** Writes the answer `key` into the API cache, as a look-up `age` ms ago would have. */
export async function cacheAnswer(
  launched: LaunchedApp,
  key: string,
  value: unknown,
  age: number,
): Promise<void> {
  const folder = folderOf(launched);
  await mkdir(folder, { recursive: true });
  await writeFile(
    path.join(folder, sha256(key)),
    JSON.stringify({ version: 1, key, storedAt: calendarNow() - age, value }),
  );
}

/** Writes the picture at `url` into the API cache, as downloaded `age` ms ago. */
export async function cachePicture(
  launched: LaunchedApp,
  url: string,
  bytes: Uint8Array,
  type: 'png' | 'gif',
  age: number,
): Promise<void> {
  const pictures = path.join(folderOf(launched), 'pictures');
  await mkdir(pictures, { recursive: true });
  await writeFile(path.join(pictures, `${sha256(bytes)}.${type}`), bytes);
  await cacheAnswer(launched, `picture:${url}`, { sha256: sha256(bytes), type }, age);
}
