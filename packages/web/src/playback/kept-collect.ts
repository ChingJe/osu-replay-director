/** Putting together what a project keeps of the website's answers and pictures. */

import { MAX_KEPT_BOARDS, MAX_KEPT_PICTURES, keptBoardKey } from '@ord/core';
import type { KeptBoard, KeptPart, KeptWebsite, PictureAnswer } from '@ord/core';
import { keptPictures, keptUsers } from './kept-website.ts';
import { onlineReads } from './online-play.ts';
import type { OnlinePlay } from './online-play.ts';
import type { PlayWebsite, WebsiteRead } from './play-website.ts';

/** One leaderboard request of the play. */
export interface BoardQuestion {
  beatmapId: number;
  mods: string[];
  limit: number;
}

/**
 * Which answers are taken: all there are, or only those the website gave now (none that has
 * expired).
 */
export type Taken = 'any' | 'fresh';

/** Undefined for a question that has no answer to take. */
function partOf<T>(
  read: WebsiteRead<T> | null,
  now: number,
  taken: Taken,
): KeptPart<T> | undefined {
  if (read === null || read.state === 'missing') return undefined;
  if (read.state === 'expired' && taken === 'fresh') return undefined;
  return read.state === 'none'
    ? { value: null, fetchedAt: now }
    : { value: read.value, fetchedAt: read.fetchedAt };
}

/** Each request of `boards` that `website` has answered, by its mods once. */
function answeredBoards(
  website: PlayWebsite,
  boards: readonly BoardQuestion[],
  now: number,
  taken: Taken,
): KeptBoard[] {
  const found = new Map<string, KeptBoard>();
  for (const question of boards) {
    const part = partOf(website.answered('osuApi.leaderboard', question), now, taken);
    if (part === undefined || found.size === MAX_KEPT_BOARDS) continue;
    const { value, fetchedAt } = part;
    const mods = [...question.mods];
    found.set(keptBoardKey(mods), { mods, scores: value?.scores ?? null, fetchedAt });
  }
  return [...found.values()];
}

/**
 * What `website` has been told of the play and of the requests `boards`, without the pictures;
 * what it was not told, is asking again, or what `taken` leaves, is left out. `now` dates the
 * answers that there is no such thing.
 */
export function collectKept(
  website: PlayWebsite,
  play: OnlinePlay,
  boards: readonly BoardQuestion[],
  now: number,
  taken: Taken,
): KeptWebsite {
  const reads = onlineReads(website, play, 'answered');
  const beatmap = partOf(reads.beatmap, now, taken);
  const player = partOf(reads.player, now, taken);
  const topPlays = partOf(reads.topPlays, now, taken);
  return {
    ...(beatmap === undefined ? {} : { beatmap }),
    ...(player === undefined ? {} : { player }),
    ...(topPlays === undefined
      ? {}
      : { topPlays: topPlays as NonNullable<KeptWebsite['topPlays']> }),
    // Until the play is drawn from newly kept data, its pool asks for the difficulty it had before.
    boards: answeredBoards(
      website,
      boards.filter(({ beatmapId }) => !beatmap || beatmap.value?.beatmapId === beatmapId),
      now,
      taken,
    ),
    avatars: [],
    pictures: [],
  };
}

/** `base` and what `more` adds to it, what `base` has as it was; `base` itself when nothing is added. */
export function mergeKept(base: KeptWebsite, more: KeptWebsite): KeptWebsite {
  const added = <T>(
    was: readonly T[],
    is: readonly T[],
    key: (item: T) => unknown,
    max: number,
  ) => {
    const had = new Set(was.map(key));
    return is.filter((item) => !had.has(key(item))).slice(0, max - was.length);
  };
  const boards = added(base.boards, more.boards, (b) => keptBoardKey(b.mods), MAX_KEPT_BOARDS);
  const avatars = added(base.avatars, more.avatars, (a) => a.userId, MAX_KEPT_PICTURES);
  const pictures = added(base.pictures, more.pictures, (p) => p.url, MAX_KEPT_PICTURES);
  const parts = (['beatmap', 'player', 'topPlays'] as const).filter(
    (part) => base[part] === undefined && more[part] !== undefined,
  );
  if (parts.length + boards.length + avatars.length + pictures.length === 0) return base;
  return {
    ...base,
    ...Object.fromEntries(parts.map((part) => [part, more[part]])),
    boards: [...base.boards, ...boards],
    avatars: [...base.avatars, ...avatars],
    pictures: [...base.pictures, ...pictures],
  };
}

interface Wanted {
  /** The players whose profile picture is wanted, each with its address. */
  faces: { userId: number; url: string }[];
  /** The other pictures: the player's cover and badges, the covers of their best scores. */
  others: string[];
}

/** The pictures the data names that it does not keep yet. */
function unkeptPictures(kept: KeptWebsite): Wanted {
  const had = keptPictures(kept);
  const faces = new Map<number, string>();
  for (const { userId, avatarUrl } of keptUsers(kept)) {
    if (avatarUrl !== null && !faces.has(userId)) faces.set(userId, avatarUrl);
  }
  const player = kept.player?.value;
  const others = new Set([
    ...(player?.coverUrl == null ? [] : [player.coverUrl]),
    ...(player?.badgeList.map((badge) => badge.imageUrl) ?? []),
    ...(kept.topPlays?.value ?? []).flatMap((score) => score.beatmap?.coverUrl ?? []),
  ]);
  const pictured = new Set(kept.avatars.map((avatar) => avatar.userId));
  return {
    faces: [...faces]
      .filter(([userId]) => !pictured.has(userId))
      .map(([userId, url]) => ({ userId, url })),
    others: [...others].filter((url) => !had.has(url)),
  };
}

/** The addresses of the pictures the data names that it does not keep yet. */
export function unkeptUrls(kept: KeptWebsite): string[] {
  const { faces, others } = unkeptPictures(kept);
  return [...new Set([...faces.map((face) => face.url), ...others])];
}

/**
 * What `grown` holds that is new since `kept`: its new parts and boards with the pictures they
 * name, and the pictures `kept` lacks.
 */
export function newSince(kept: KeptWebsite, grown: KeptWebsite): KeptWebsite {
  const parts = (['beatmap', 'player', 'topPlays'] as const).filter(
    (part) => kept[part] === undefined && grown[part] !== undefined,
  );
  const hadBoards = new Set(kept.boards.map((board) => keptBoardKey(board.mods)));
  const added: KeptWebsite = {
    ...Object.fromEntries(parts.map((part) => [part, grown[part]])),
    boards: grown.boards.filter((board) => !hadBoards.has(keptBoardKey(board.mods))),
    avatars: [],
    pictures: [],
  };
  const players = new Set(keptUsers(added).map((user) => user.userId));
  const named = new Set(unkeptUrls(added));
  const hadFaces = new Set(kept.avatars.map((avatar) => avatar.userId));
  const hadPictures = new Set(kept.pictures.map((picture) => picture.url));
  return {
    ...added,
    avatars: grown.avatars.filter(({ userId }) => players.has(userId) || !hadFaces.has(userId)),
    pictures: grown.pictures.filter(({ url }) => named.has(url) || !hadPictures.has(url)),
  };
}

/**
 * `kept` with the pictures it names that `keep` could copy (by address, in order; at most
 * `batch` at a call), as many as a project holds. One that cannot be had now is the one
 * `before` kept of the address. With `wanted`, only the addresses it takes are asked for.
 */
export async function withPictures(
  kept: KeptWebsite,
  keep: (urls: string[]) => Promise<readonly PictureAnswer[]>,
  batch: number,
  before?: KeptWebsite,
  wanted: (url: string) => boolean = () => true,
): Promise<KeptWebsite> {
  const { faces, others } = unkeptPictures(kept);
  const had = before === undefined ? new Map<string, string>() : keptPictures(before);
  const urls = unkeptUrls(kept).filter(wanted);
  const hashes = new Map<string, string>();
  for (let from = 0; from < urls.length; from += batch) {
    const asked = urls.slice(from, from + batch);
    const told = await keep(asked);
    asked.forEach((url, index) => {
      const sha256 = told[index] ?? had.get(url);
      if (typeof sha256 === 'string') hashes.set(url, sha256);
    });
  }
  return mergeKept(kept, {
    boards: [],
    avatars: faces.flatMap(({ userId, url }) => {
      const sha256 = hashes.get(url);
      return sha256 === undefined ? [] : [{ userId, sha256 }];
    }),
    pictures: others.flatMap((url) => {
      const sha256 = hashes.get(url);
      return sha256 === undefined ? [] : [{ url, sha256 }];
    }),
  });
}
