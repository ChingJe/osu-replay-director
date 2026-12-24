/**
 * The players the API cache holds and the one a project keeps, to fill a clip from one of them.
 * Everything comes from what is on disk, however old: nothing is asked of the website.
 */

import { PLAYER_PICTURE_TYPES, checkOsuUser } from '@ord/core';
import type {
  AssetInfo,
  ImageType,
  KeptPlayer,
  OsuKnownPlayer,
  OsuPlayerCopy,
  OsuUser,
  PlayerCopyPicture,
} from '@ord/core';
import type { AssetLibrary } from '../assets/asset-library.ts';
import { OrdError } from '../errors.ts';
import { inGroups } from './cache.ts';
import type { ApiCache, CacheEntry } from './cache.ts';
import type { PictureStore } from './pictures.ts';

export interface KnownPlayersOptions {
  cache: ApiCache;
  pictures: Pick<PictureStore, 'kept' | 'keptBytes'>;
  /** The pictures projects keep, in the library, by hash. */
  keptPictures: {
    bytes(sha256: string): Promise<{ type: ImageType; bytes: Uint8Array } | null>;
  };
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

const keptEntry = (kept: KeptPlayer): CacheEntry<OsuUser> => ({
  value: kept.user,
  storedAt: kept.fetchedAt,
});

/** The hash of the picture at `url` the project's player keeps; null when it keeps none. */
function keptHash(kept: KeptPlayer | undefined, url: string): string | null {
  return kept?.pictures.find((picture) => picture.url === url)?.sha256 ?? null;
}

export class KnownPlayers {
  private readonly options: KnownPlayersOptions;

  constructor(options: KnownPlayersOptions) {
    this.options = options;
  }

  /** Each player once, by their newest answer, the most recently looked up first. */
  async list(kept?: KeptPlayer): Promise<OsuKnownPlayer[]> {
    const players = await this.newestOfEach(kept);
    return inGroups(players, async ({ value: user, storedAt }) => ({
      userId: user.userId,
      username: user.username,
      countryCode: user.countryCode,
      globalRank: user.globalRank,
      avatar:
        user.avatarUrl === null
          ? null
          : ((await this.options.pictures.kept(user.avatarUrl))?.sha256 ??
            keptHash(kept, user.avatarUrl)),
      lookedUpAt: storedAt,
    }));
  }

  /**
   * The newest answer about `userId`, the cache's or the project's `kept` one, with those of
   * their pictures on disk that `wanted` names added to the asset folder.
   */
  async copy(
    userId: number,
    wanted: readonly PlayerCopyPicture[],
    kept?: KeptPlayer,
  ): Promise<OsuPlayerCopy> {
    const user = await this.find(userId, kept);
    if (user === null) {
      throw new OrdError('NOT_FOUND', 'That player is not in the API cache any more.');
    }
    const unread: string[] = [];
    const copied = async (
      url: string | null,
      name: string,
      shownAs = name,
    ): Promise<AssetInfo | null> => {
      const picture = url === null ? null : await this.pictureBytes(url, kept);
      if (picture === null) return null;
      const extension = picture.type === 'jpeg' ? 'jpg' : picture.type;
      try {
        return await this.options.assets.addPicture(
          picture.bytes,
          `${user.username} ${name}.${extension}`,
          PLAYER_PICTURE_TYPES,
        );
      } catch (error) {
        if (!(error instanceof OrdError && error.code === 'UNSUPPORTED_TYPE')) throw error;
        unread.push(shownAs);
        return null;
      }
    };
    const avatar = wanted.includes('avatar')
      ? await copied(user.avatarUrl, 'avatar', 'profile picture')
      : null;
    const cover = wanted.includes('cover') ? await copied(user.coverUrl, 'cover') : null;
    const badges: OsuPlayerCopy['badges'] = [];
    if (wanted.includes('badges')) {
      for (const [index, badge] of user.badgeList.entries()) {
        const picture = await copied(badge.imageUrl, `badge ${index + 1}`);
        if (picture !== null) badges.push({ picture, description: badge.description });
      }
    }
    return { user, avatar, cover, badges, unread };
  }

  private async pictureBytes(url: string, kept: KeptPlayer | undefined) {
    const cached = await this.options.pictures.keptBytes(url);
    const sha256 = keptHash(kept, url);
    return cached ?? (sha256 === null ? null : await this.options.keptPictures.bytes(sha256));
  }

  private async newestOfEach(kept?: KeptPlayer): Promise<CacheEntry<OsuUser>[]> {
    const newest = new Map<number, CacheEntry<OsuUser>>();
    const cached = await this.options.cache.all('user');
    for (const entry of [...cached, ...(kept === undefined ? [] : [keptEntry(kept)])]) {
      const player = playerIn(entry);
      if (player === null) continue;
      const known = newest.get(player.value.userId);
      if (known === undefined || known.storedAt < player.storedAt) {
        newest.set(player.value.userId, player);
      }
    }
    return [...newest.values()].sort((a, b) => b.storedAt - a.storedAt);
  }

  private async find(userId: number, kept: KeptPlayer | undefined): Promise<OsuUser | null> {
    // Every look-up writes the entry by id, a look-up by name included, so it is the newest.
    const byId = playerIn(await this.options.cache.kept('user', `id:${userId}`));
    if (kept?.user.userId === userId && (byId === null || byId.storedAt < kept.fetchedAt)) {
      return kept.user;
    }
    if (byId !== null) return byId.value;
    const players = await this.newestOfEach();
    return players.find((player) => player.value.userId === userId)?.value ?? null;
  }
}
