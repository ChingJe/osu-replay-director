/** Putting together what a project keeps of the website's answers and pictures. */

import { MAX_KEPT_BOARDS, MAX_KEPT_PICTURES, keptBoardKey } from '@ord/core';
import type {
  KeptBoard,
  KeptOfPlay,
  KeptOfPlayer,
  KeptPart,
  KeptWebsite,
  PictureAnswer,
} from '@ord/core';
import type { EditTimeline, PlayNumber } from '@ord/core/edit';
import { keptOfPlayers, keptPictures, keptUsers, ofPlayer } from './kept-website.ts';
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

type Lists = 'boards' | 'avatars' | 'pictures';

/** Undefined for a question that has no answer to take. */
function partOf<T>(read: WebsiteRead<T> | null, taken: Taken): KeptPart<T> | undefined {
  if (read === null || read.state === 'missing') return undefined;
  if (read.state === 'expired' && taken === 'fresh') return undefined;
  return { value: read.state === 'none' ? null : read.value, fetchedAt: read.fetchedAt };
}

/** Each request of `boards` that `website` has answered, by its mods once. */
function answeredBoards(
  website: PlayWebsite,
  boards: readonly BoardQuestion[],
  taken: Taken,
): KeptBoard[] {
  const found = new Map<string, KeptBoard>();
  for (const question of boards) {
    const part = partOf(website.answered('osuApi.leaderboard', question), taken);
    if (part === undefined || found.size === MAX_KEPT_BOARDS) continue;
    const { value, fetchedAt } = part;
    const mods = [...question.mods];
    found.set(keptBoardKey(mods), { mods, scores: value?.scores ?? null, fetchedAt });
  }
  return [...found.values()];
}

const isEmpty = (of: KeptOfPlayer): boolean => of.player === undefined && of.topPlays === undefined;

function othersField(others: KeptOfPlay[]): Pick<KeptWebsite, 'others'> {
  const told = others.filter((of) => !isEmpty(of));
  return told.length === 0 ? {} : { others: told };
}

/** The parts `more` has and `base` has not. */
function addedOfPlayer(base: KeptOfPlayer, more: KeptOfPlayer): KeptOfPlayer {
  return {
    ...(base.player === undefined && more.player !== undefined ? { player: more.player } : {}),
    ...(base.topPlays === undefined && more.topPlays !== undefined
      ? { topPlays: more.topPlays }
      : {}),
  };
}

/** What `more` has besides its boards and pictures, and `base` has not. */
function addedParts(base: KeptWebsite, more: KeptWebsite): Omit<KeptWebsite, Lists> {
  return {
    ...(base.beatmap === undefined && more.beatmap !== undefined ? { beatmap: more.beatmap } : {}),
    ...addedOfPlayer(base, more),
    ...othersField(
      (more.others ?? []).map((of) => ({
        play: of.play,
        ...addedOfPlayer(ofPlayer(base, of.play), of),
      })),
    ),
  };
}

function withOthers(base: KeptWebsite, added: readonly KeptOfPlay[]): KeptOfPlay[] {
  const had = base.others ?? [];
  const fresh = added.filter(({ play }) => !had.some((of) => of.play === play));
  return [...had.map((of) => ({ ...of, ...added.find(({ play }) => play === of.play) })), ...fresh];
}

/**
 * What `website` has been told of `asked`, the project's play `play`, and of the requests
 * `boards`, without the pictures; what it was not told, is asking again, or what `taken` leaves,
 * is left out.
 */
export function collectKept(
  website: PlayWebsite,
  play: PlayNumber,
  asked: OnlinePlay,
  boards: readonly BoardQuestion[],
  taken: Taken,
): KeptWebsite {
  const reads = onlineReads(website, asked, 'answered');
  const beatmap = partOf(reads.beatmap, taken);
  const player = partOf(reads.player, taken);
  const topPlays = partOf(reads.topPlays, taken);
  const own: KeptOfPlayer = {
    ...(player === undefined ? {} : { player }),
    ...(topPlays === undefined
      ? {}
      : { topPlays: topPlays as NonNullable<KeptOfPlayer['topPlays']> }),
  };
  return {
    ...(beatmap === undefined ? {} : { beatmap }),
    ...(play === 1 ? own : othersField([{ play, ...own }])),
    boards: answeredBoards(website, boards, taken),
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
  const { others, ...parts } = addedParts(base, more);
  const lists = boards.length + avatars.length + pictures.length;
  if (others === undefined && Object.keys(parts).length + lists === 0) return base;
  return {
    ...base,
    ...parts,
    ...(others === undefined ? {} : { others: withOthers(base, others) }),
    boards: [...base.boards, ...boards],
    avatars: [...base.avatars, ...avatars],
    pictures: [...base.pictures, ...pictures],
  };
}

interface Wanted {
  /** The players whose profile picture is wanted, each with its address. */
  faces: { userId: number; url: string }[];
  /** The other pictures: each player's cover and badges, the covers of their best scores. */
  others: string[];
}

/** The pictures the data names that it does not keep yet. */
function unkeptPictures(kept: KeptWebsite): Wanted {
  const had = keptPictures(kept);
  const faces = new Map<number, string>();
  for (const { userId, avatarUrl } of keptUsers(kept)) {
    if (avatarUrl !== null && !faces.has(userId)) faces.set(userId, avatarUrl);
  }
  const others = new Set(
    keptOfPlayers(kept).flatMap(({ player, topPlays }) => [
      ...(player?.value?.coverUrl == null ? [] : [player.value.coverUrl]),
      ...(player?.value?.badgeList.map((badge) => badge.imageUrl) ?? []),
      ...(topPlays?.value ?? []).flatMap((score) => score.beatmap?.coverUrl ?? []),
    ]),
  );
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
  const hadBoards = new Set(kept.boards.map((board) => keptBoardKey(board.mods)));
  const added: KeptWebsite = {
    ...addedParts(kept, grown),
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

const NOTHING_KEPT: KeptWebsite = { boards: [], avatars: [], pictures: [] };

/** The pictures of `from` that `kept` names and lacks. */
function picturesFor(
  kept: KeptWebsite,
  from: KeptWebsite,
): Pick<KeptWebsite, 'avatars' | 'pictures'> {
  const players = new Set(keptUsers(kept).map((user) => user.userId));
  const named = new Set(unkeptUrls(kept));
  return {
    avatars: from.avatars.filter(({ userId }) => players.has(userId)),
    pictures: from.pictures.filter(({ url }) => named.has(url)),
  };
}

/** What of `added` a project that keeps `kept` can use too when its second play is of another replay. */
function addedWithoutOthers(kept: KeptWebsite, added: KeptWebsite): KeptWebsite {
  const { others: _others, ...parts } = added;
  const grown = mergeKept(kept, { ...parts, avatars: [], pictures: [] });
  return { ...parts, ...picturesFor(grown, added) };
}

/** `kept` without the second play and the pictures of it alone. */
export const ofFirstAlone = (kept: KeptWebsite): KeptWebsite =>
  addedWithoutOthers(NOTHING_KEPT, kept);

/** What the website told while the replay with the hash `second` was the second; undefined: none was. */
export interface ToldOfPlays {
  readonly website: KeptWebsite;
  readonly second: string | undefined;
}

interface KeepingProject {
  readonly timeline: Pick<EditTimeline, 'others'>;
  readonly website?: KeptWebsite | undefined;
}

export const secondReplay = ({ others }: KeepingProject['timeline']): string | undefined =>
  others?.[0]?.replay.hash;

/** Whether the second play of `project` is still of the replay with the hash `second`. */
export const hasSecond = (project: KeepingProject, second: string | undefined): boolean =>
  secondReplay(project.timeline) === second;

/** What of `told` can be added to what `project` keeps. */
export function toAdd(
  { website: told, second }: ToldOfPlays,
  project: KeepingProject,
): KeptWebsite {
  return hasSecond(project, second)
    ? told
    : addedWithoutOthers(project.website ?? NOTHING_KEPT, told);
}

/** What `project` is to keep in the place of what it keeps. Of a second play that `told` is not of, it keeps what it has. */
export function toKeep(told: ToldOfPlays, project: KeepingProject): KeptWebsite {
  if (hasSecond(project, told.second)) return told.website;
  const { website = NOTHING_KEPT } = project;
  const own: KeptWebsite = {
    ...NOTHING_KEPT,
    ...(website.others === undefined ? {} : { others: website.others }),
  };
  const next = mergeKept(own, addedWithoutOthers(own, told.website));
  return mergeKept(next, { ...NOTHING_KEPT, ...picturesFor(next, website) });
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
