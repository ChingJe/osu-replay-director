/**
 * What a place of the project that draws the osu! website's values lacks of them, and what the
 * Inspector's line and the monitor's mark say of it.
 */

import { MONTH_NAMES, madeByNewer } from '@ord/core';
import type { BoardQuery, OsuApiState } from '@ord/core';
import type { OtherPlay, PerPlay } from '@ord/core/edit';
import { isApiUsable } from '../playback/api-usable.ts';
import type { OnlineReads } from '../playback/online-play.ts';
import { isWanting } from '../playback/play-website.ts';
import type { MissingReason, WebsiteRead } from '../playback/play-website.ts';
import type { WebsiteNeeds } from './website-needs.ts';

export interface WebsitePlay {
  /** Null until the application has said it. */
  readonly state: OsuApiState | null;
  readonly player: 'named' | 'auto' | 'nobody';
  /** Null until the play has its first answers. */
  readonly reads: OnlineReads | null;
  /** Of each request of the board; none where there is nothing to ask. */
  boardReads(query: Readonly<BoardQuery>): readonly (WebsiteRead<unknown> | null)[];
}

export interface WebsiteLack {
  readonly why: MissingReason;
  /** When the oldest of the data in use was had, ms since 1970; null when none of it has expired. */
  readonly since: number | null;
}

/** The parts of the play `needs` names; null for one with no answer, asked for or not. */
function partsOf(needs: WebsiteNeeds, play: WebsitePlay): (WebsiteRead<unknown> | null)[] {
  const { reads } = play;
  const parts: (WebsiteRead<unknown> | null)[] = [];
  const named = play.player === 'named';
  if (named && needs.player) parts.push(reads?.player ?? null);
  if (named && needs.topPlays) {
    parts.push(reads?.player ?? null);
    // Asked only once the player is known and a card is drawn: not lacking before that.
    if (reads?.topPlays != null) parts.push(reads.topPlays);
  }
  if (needs.beatmap) parts.push(reads?.beatmap ?? null);
  for (const query of needs.boards) {
    const own = play.boardReads(query);
    if (own.length > 0) parts.push(...own);
    // Without the beatmap no board is asked for: it tells why there is none.
    else if (reads?.beatmap == null || !('value' in reads.beatmap)) {
      parts.push(reads?.beatmap ?? null);
    }
  }
  return parts;
}

const REASONS: readonly MissingReason[] = ['refused', 'unreachable', 'other'];

/**
 * What a place that draws `needs` lacks; null when nothing is known to be lacking. A part with no
 * answer yet hides nothing of what the others say.
 */
function websiteLack(needs: WebsiteNeeds, play: WebsitePlay): WebsiteLack | null {
  const { state } = play;
  if (state === null) return null;
  const parts = partsOf(needs, play);
  if (parts.length === 0) return null;
  if (!isApiUsable(state)) {
    // Expired data in hand is drawn all the same.
    const had = parts.every((part) => part !== null && part.state !== 'missing');
    return had ? null : { why: state as MissingReason, since: null };
  }
  // A part not asked for because the API was not set up then is being asked for again; one that
  // has only aged, which nobody refused, lacks nothing.
  const short = parts.filter(
    (part) => isWanting(part) && part !== null && 'reason' in part && part.reason !== null,
  );
  const why = REASONS.find((reason) =>
    short.some((part) => part !== null && 'reason' in part && part.reason === reason),
  );
  if (why === undefined) return null;
  const expired = short.some((part) => part?.state === 'expired');
  const dates = parts.flatMap((part) =>
    part !== null && 'fetchedAt' in part ? [part.fetchedAt] : [],
  );
  return { why, since: expired ? Math.min(...dates) : null };
}

/** `20 Dec 2026, 14:05`, in this computer's zone. */
export function websiteTime(ms: number): string {
  const date = new Date(ms);
  const two = (part: number) => String(part).padStart(2, '0');
  return `${websiteDay(ms)}, ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The sentence for why the website gave no answer. */
export function whyUnanswered(reason: MissingReason): string {
  return unanswered(reason === 'unreachable' || reason === 'refused' ? reason : 'other').text;
}

export function websiteDay(ms: number): string {
  const date = new Date(ms);
  return `${date.getDate()} ${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;
}

export type WebsiteSection = 'player' | 'beatmap' | 'board' | 'localBoard' | 'project' | 'youtube';

/** What a place of the project draws of one kind; `localBoard` is a leaderboard that lists local replays for want of the osu! API. */
export interface SectionNeeds {
  readonly section: WebsiteSection;
  /** Of which play it is; left out: the first. */
  readonly play?: OtherPlay;
  readonly needs: WebsiteNeeds;
}

const COMES_FROM: Readonly<Record<WebsiteSection, string>> = {
  player: 'Country, ranks and pp come from the osu! website.',
  beatmap: 'Status, favourites, plays and the date come from the osu! website.',
  board: 'The leaderboard comes from the osu! website.',
  localBoard:
    'This leaderboard lists the replays in your library. With the osu! API it lists the scores of the osu! website.',
  project: 'Leaderboards, player and beatmap data come from the osu! website.',
  youtube: 'Country and rank come from the osu! website.',
};

const NO_DATA = 'No osu! website data';
const AUTO: WebsiteHint = {
  text: 'Auto has no profile on the osu! website.',
  tip: 'Type the values, or fill in a player.',
  action: null,
};

export interface WebsiteHint {
  readonly text: string;
  /** One line for each thing it says. */
  readonly tip: string;
  readonly action: 'setup' | 'retry' | null;
}

function unanswered(why: 'unreachable' | 'refused' | 'other'): Omit<WebsiteHint, 'tip'> {
  switch (why) {
    case 'unreachable':
      return { text: 'The osu! website cannot be reached.', action: 'retry' };
    case 'refused':
      return { text: 'The osu! website refused the client id or secret.', action: 'setup' };
    case 'other':
      return { text: 'The osu! website did not answer.', action: 'retry' };
  }
}

/** The line for `why`, whose tip says `lines` and what else there is to say. */
function words(why: MissingReason, since: number | null, lines: readonly string[]): WebsiteHint {
  const tip = (more: string | null) => [...lines, ...(more === null ? [] : [more])].join('\n');
  switch (why) {
    case 'notConfigured':
      return { text: NO_DATA, tip: tip(null), action: 'setup' };
    case 'keychainUnavailable':
      return {
        text: NO_DATA,
        tip: tip(
          'This system offers no keychain to keep the osu! API secret in, so the API cannot be set up here.',
        ),
        action: null,
      };
    case 'newerFile':
      return {
        text: NO_DATA,
        tip: tip(madeByNewer('The file with your osu! API credentials')),
        action: null,
      };
    case 'unreachable':
    case 'refused':
    case 'other':
      return {
        ...unanswered(why),
        tip: tip(since === null ? null : `Showing its data of ${websiteDay(since)}.`),
      };
  }
}

export interface WebsiteLineActions {
  setUp(): void;
  retry(): void;
  readonly retrying: boolean;
}

/** What the places `lacks` are of lack in all; null when there is none. */
function lackOfAll(lacks: readonly WebsiteLack[]): WebsiteLack | null {
  // The state of the API is the same for all of them, so either every one lacks it or none does.
  const why = REASONS.find((reason) => lacks.some((lack) => lack.why === reason)) ?? lacks[0]?.why;
  if (why === undefined) return null;
  const dates = lacks.flatMap(({ since }) => (since === null ? [] : [since]));
  return { why, since: dates.length === 0 ? null : Math.min(...dates) };
}

function lackOf({ section, needs }: SectionNeeds, play: WebsitePlay): WebsiteLack | null {
  if (section !== 'localBoard') return websiteLack(needs, play);
  const { state } = play;
  return state === null || isApiUsable(state) ? null : { why: state as MissingReason, since: null };
}

/**
 * The one line of a place that draws `sections`; null when it has none. With `hideUnset` the place
 * does not say that the API is not set up.
 */
export function websiteHint(
  sections: readonly SectionNeeds[],
  plays: PerPlay<WebsitePlay>,
  hideUnset = false,
): WebsiteHint | null {
  const { state } = plays.first;
  const ofAuto = ({ section, play }: SectionNeeds): boolean =>
    section === 'player' && plays.of(play ?? 1).player === 'auto';
  const auto = sections.some((one) => ofAuto(one) && one.needs.untyped === true);
  const lacks = sections
    .filter((one) => !ofAuto(one))
    .flatMap((one) => {
      const lack = lackOf(one, plays.of(one.play ?? 1));
      return lack === null ? [] : [{ from: COMES_FROM[one.section], ...lack }];
    });
  const lack = lackOfAll(lacks);
  const unset = state !== null && !isApiUsable(state);
  if (lack === null || (unset && hideUnset)) return auto ? AUTO : null;
  return words(lack.why, lack.since, [
    ...new Set(lacks.map(({ from }) => from)),
    ...(auto ? [`${AUTO.text} ${AUTO.tip}`] : []),
  ]);
}

export interface WebsiteBadge {
  readonly kind: 'setup' | 'old' | 'missing';
  readonly text: string;
  /** What it says on hover; null where the text says all. */
  readonly tip: string | null;
}

/** The mark for a video that draws `needs` of its plays, at time `now`; null when there is none. */
export function websiteBadge(
  needs: PerPlay<WebsiteNeeds>,
  plays: PerPlay<WebsitePlay>,
  now: number,
): WebsiteBadge | null {
  const lacks = plays.entries().flatMap(([play, own]) => websiteLack(needs.of(play), own) ?? []);
  const lack = lackOfAll(lacks);
  if (lack === null) return null;
  // A play with nothing at all is worse off than one with old data.
  const { why, since } = lacks.find((own) => own.since === null) ?? lack;
  if (why === 'notConfigured') return { kind: 'setup', text: 'NO WEBSITE DATA', tip: null };
  if (why === 'keychainUnavailable' || why === 'newerFile') return null;
  const cause = whyUnanswered(why).replace(/\.$/u, '');
  if (since === null) {
    const tip = `${cause}, and there is no earlier data of this play.`;
    return { kind: 'missing', text: 'NO WEBSITE DATA', tip };
  }
  const date = new Date(since);
  const day = `${date.getDate()} ${MONTH_NAMES[date.getMonth()]!.toUpperCase()}`;
  const year = date.getFullYear() === new Date(now).getFullYear() ? '' : ` ${date.getFullYear()}`;
  return {
    kind: 'old',
    text: `WEBSITE DATA OF ${day}${year}`,
    tip: `${cause}. The preview and the export use its data of ${websiteDay(since)}.`,
  };
}
