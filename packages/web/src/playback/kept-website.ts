/**
 * The website's data a project keeps (`StudioProject.website`), in the terms of the questions
 * `PlayWebsite` asks.
 */

import { MAX_KEPT_BOARDS, keptBoardKey } from '@ord/core';
import type {
  IpcRequest,
  IpcResponse,
  KeptOfPlayer,
  KeptPart,
  KeptPlayer,
  KeptWebsite,
  PictureAnswer,
} from '@ord/core';
import type { PlayNumber } from '@ord/core/edit';
import type { Ask } from './online-play.ts';
import type { ReadChannel, WebsiteRead } from './play-website.ts';

/** What `kept` has of the player of `play` alone. */
export function ofPlayer(kept: KeptWebsite, play: PlayNumber): KeptOfPlayer {
  return play === 1 ? kept : (kept.others?.find((of) => of.play === play) ?? {});
}

/** `kept` as the feed of `play` asks it: with that play's player. */
export function keptFor(kept: KeptWebsite | undefined, play: PlayNumber): KeptWebsite | undefined {
  if (kept === undefined || play === 1) return kept;
  const { player: _player, topPlays: _topPlays, others: _others, ...shared } = kept;
  const { player, topPlays } = ofPlayer(kept, play);
  return {
    ...shared,
    ...(player === undefined ? {} : { player }),
    ...(topPlays === undefined ? {} : { topPlays }),
  };
}

/** What `kept` has of each player, the first play's first. */
export function keptOfPlayers(kept: KeptWebsite): KeptOfPlayer[] {
  return [kept, ...(kept.others ?? [])];
}

/** Whether `after` holds everything `before` does, each as it was. */
export function isGrownFrom(
  before: KeptWebsite | undefined,
  after: KeptWebsite | undefined,
): boolean {
  if (before === after) return true;
  if (before === undefined || after === undefined) return false;
  const same = <T>(was: T | undefined, is: T | undefined) => was === undefined || was === is;
  const sameOfPlayer = (was: KeptOfPlayer, is: KeptOfPlayer) =>
    same(was.player, is.player) && same(was.topPlays, is.topPlays);
  const all = <T>(was: readonly T[], is: readonly T[]) => {
    const there = new Set(is);
    return was.every((item) => there.has(item));
  };
  return (
    same(before.beatmap, after.beatmap) &&
    sameOfPlayer(before, after) &&
    (before.others ?? []).every((was) => sameOfPlayer(was, ofPlayer(after, was.play))) &&
    all(before.boards, after.boards) &&
    all(before.avatars, after.avatars) &&
    all(before.pictures, after.pictures)
  );
}

function answer<T>(value: T | null, fetchedAt: number): WebsiteRead<T> {
  return value === null ? { state: 'none', fetchedAt } : { state: 'fresh', value, fetchedAt };
}

function partAnswer(part: KeptPart<unknown> | undefined): WebsiteRead<unknown> | null {
  return part === undefined ? null : answer(part.value, part.fetchedAt);
}

function boardAnswer(
  kept: KeptWebsite,
  { beatmapId, mods }: { beatmapId: number; mods: string[] },
): WebsiteRead<unknown> | null {
  const of = kept.beatmap?.value;
  if (of != null && of.beatmapId !== beatmapId) return null;
  const key = keptBoardKey(mods);
  const board = kept.boards.find((entry) => keptBoardKey(entry.mods) === key);
  if (board === undefined) {
    // A project that is full takes no further board: it is as if the website had not given it.
    return kept.boards.length < MAX_KEPT_BOARDS ? null : { state: 'missing', reason: 'other' };
  }
  const { scores, fetchedAt } = board;
  const value = scores === null ? null : { beatmapId, mods: [...mods], scores, fetchedAt };
  return answer(value, fetchedAt);
}

/** What `kept` answers to a question; null where the website is to be asked. */
export function keptAnswer(
  kept: KeptWebsite,
  channel: ReadChannel,
  question: object,
): WebsiteRead<unknown> | null {
  if (channel === 'osuApi.beatmap') return partAnswer(kept.beatmap);
  if (channel === 'osuApi.user') return partAnswer(kept.player);
  if (channel === 'osuApi.userBest') return partAnswer(kept.topPlays);
  return boardAnswer(kept, question as { beatmapId: number; mods: string[] });
}

/** The players the kept data names, the project's own first, then those of the boards in order. */
export function keptUsers(kept: KeptWebsite): { userId: number; avatarUrl: string | null }[] {
  const plays = keptOfPlayers(kept);
  const scores = [
    ...kept.boards.flatMap((board) => board.scores ?? []),
    ...plays.flatMap(({ topPlays }) => topPlays?.value ?? []),
  ];
  return [
    ...plays.flatMap(({ player }) => player?.value ?? []),
    ...scores.map((score) => score.user),
  ];
}

/** The pictures `kept` has, by their address: the SHA-256 of each. */
export function keptPictures(kept: KeptWebsite): Map<string, string> {
  const found = new Map(kept.pictures.map((picture) => [picture.url, picture.sha256]));
  const faces = new Map(kept.avatars.map((avatar) => [avatar.userId, avatar.sha256]));
  for (const { userId, avatarUrl } of keptUsers(kept)) {
    const sha256 = faces.get(userId);
    if (avatarUrl !== null && sha256 !== undefined) found.set(avatarUrl, sha256);
  }
  return found;
}

/** The kept player of `play`, as the players looked up before take it; undefined when none is kept. */
export function keptPlayerOf(
  kept: KeptWebsite | undefined,
  play: PlayNumber,
): KeptPlayer | undefined {
  if (kept === undefined) return undefined;
  const part = ofPlayer(kept, play).player;
  if (part === undefined || part.value === null) return undefined;
  const user = part.value;
  const have = keptPictures(kept);
  const urls = [user.avatarUrl, user.coverUrl, ...user.badgeList.map((badge) => badge.imageUrl)];
  const pictures = [...new Set(urls)].flatMap((url) => {
    const sha256 = url === null ? undefined : have.get(url);
    return url === null || sha256 === undefined ? [] : [{ url, sha256 }];
  });
  return { user, fetchedAt: part.fetchedAt, pictures };
}

/** `ask`, which answers for the pictures the project keeps without asking for them. */
export function askingKept(kept: () => KeptWebsite | undefined, ask: Ask): Ask {
  return async <C extends Parameters<Ask>[0]>(channel: C, request: IpcRequest<C>) => {
    const data = channel === 'osuApi.pictures' ? kept() : undefined;
    if (data === undefined) return ask(channel, request);
    const { urls, ...terms } = request as IpcRequest<'osuApi.pictures'>;
    const have = keptPictures(data);
    const others = urls.filter((url) => !have.has(url));
    const told =
      others.length === 0 ? [] : await ask('osuApi.pictures', { ...terms, urls: others });
    if (told === null && others.length === urls.length) return null;
    const got = new Map(others.map((url, index) => [url, told?.[index] ?? null]));
    const all: PictureAnswer[] = urls.map((url) => have.get(url) ?? got.get(url) ?? null);
    return all as IpcResponse<C>;
  };
}
