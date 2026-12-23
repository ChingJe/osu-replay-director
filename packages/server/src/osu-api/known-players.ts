/**
 * The players the API cache holds, to fill a clip from one of them. Everything comes from what
 * earlier look-ups left on disk, however old: nothing is asked of the website.
 */

import { PLAYER_PICTURE_TYPES, checkOsuUser } from '@ord/core';
import type {
  AssetInfo,
  OsuKnownPlayer,
  OsuPlayerCopy,
  OsuUser,
  PlayerCopyPicture,
} from '@ord/core';
import type { AssetLibrary } from '../assets/asset-library.ts';
import { OrdError } from '../errors.ts';
import type { ApiCache, CacheEntry } from './cache.ts';
import type { PictureStore } from './pictures.ts';

export interface KnownPlayersOptions {
  cache: ApiCache;
  pictures: Pick<PictureStore, 'kept' | 'keptBytes'>;
  assets: Pick<AssetLibrary, 'addPicture'>;
}

/** The entry of a player, unless the file holds something else. */
function playerIn(entry: CacheEntry<unknown> | null): CacheEntry<OsuUser> | null {
  if (entry === null) return null;
  try {
    checkOsuUser(entry.value, 'user');
  } catch {
    return null;
  }
  return entry as CacheEntry<OsuUser>;
}

export class KnownPlayers {
  private readonly options: KnownPlayersOptions;

  constructor(options: KnownPlayersOptions) {
    this.options = options;
  }

  /** Each player once, by their newest answer, the most recently looked up first. */
  async list(): Promise<OsuKnownPlayer[]> {
    const players = await this.newestOfEach();
    return Promise.all(
      players.map(async ({ value: user, storedAt }) => ({
        userId: user.userId,
        username: user.username,
        countryCode: user.countryCode,
        globalRank: user.globalRank,
        avatar:
          user.avatarUrl === null
            ? null
            : ((await this.options.pictures.kept(user.avatarUrl))?.sha256 ?? null),
        lookedUpAt: storedAt,
      })),
    );
  }

  /**
   * The newest answer about `userId`, with those of their kept pictures that `wanted` names added
   * to the asset folder.
   */
  async copy(userId: number, wanted: readonly PlayerCopyPicture[]): Promise<OsuPlayerCopy> {
    const user = await this.find(userId);
    if (user === null) {
      throw new OrdError('NOT_FOUND', 'That player is not in the API cache any more.');
    }
    let refused = 0;
    const copied = async (url: string | null, name: string): Promise<AssetInfo | null> => {
      const picture = url === null ? null : await this.options.pictures.keptBytes(url);
      if (picture === null) return null;
      if (!(PLAYER_PICTURE_TYPES as readonly string[]).includes(picture.type)) {
        refused++;
        return null;
      }
      const extension = picture.type === 'jpeg' ? 'jpg' : picture.type;
      return this.options.assets.addPicture(
        picture.bytes,
        `${user.username} ${name}.${extension}`,
        PLAYER_PICTURE_TYPES,
      );
    };
    const avatar = wanted.includes('avatar') ? await copied(user.avatarUrl, 'avatar') : null;
    const cover = wanted.includes('cover') ? await copied(user.coverUrl, 'cover') : null;
    const badges: OsuPlayerCopy['badges'] = [];
    if (wanted.includes('badges')) {
      for (const [index, badge] of user.badgeList.entries()) {
        const picture = await copied(badge.imageUrl, `badge ${index + 1}`);
        if (picture !== null) badges.push({ picture, description: badge.description });
      }
    }
    return { user, avatar, cover, badges, refused };
  }

  private async newestOfEach(): Promise<CacheEntry<OsuUser>[]> {
    const newest = new Map<number, CacheEntry<OsuUser>>();
    for (const entry of await this.options.cache.all('user')) {
      const player = playerIn(entry);
      if (player === null) continue;
      const known = newest.get(player.value.userId);
      if (known === undefined || known.storedAt < player.storedAt) {
        newest.set(player.value.userId, player);
      }
    }
    return [...newest.values()].sort((a, b) => b.storedAt - a.storedAt);
  }

  private async find(userId: number): Promise<OsuUser | null> {
    // Every look-up writes the entry by id, a look-up by name included, so it is the newest.
    const byId = playerIn(await this.options.cache.kept('user', `id:${userId}`));
    if (byId !== null) return byId.value;
    const players = await this.newestOfEach();
    return players.find((player) => player.value.userId === userId)?.value ?? null;
  }
}
