/**
 * What a place of the project that draws the osu! website's values lacks of them, and what the
 * Inspector's line and the monitor's mark say of it.
 */

import { madeByNewer } from '@ord/core';
import type { BoardQuery, OsuApiState } from '@ord/core';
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export type WebsiteSection = 'player' | 'beatmap' | 'board' | 'project' | 'youtube';

const COMES_FROM: Readonly<Record<WebsiteSection, string>> = {
  player: 'Country, ranks and pp come from the osu! website.',
  beatmap: 'Status, favourites, plays and the date come from the osu! website.',
  board: 'The leaderboard comes from the osu! website.',
  project: 'Leaderboards, player and beatmap data come from the osu! website.',
  youtube: 'Country and rank come from the osu! website.',
};

const AUTO = 'Auto has no profile on the osu! website. Type the values, or fill in a player.';

export interface WebsiteHint {
  readonly text: string;
  readonly action: 'setup' | 'retry' | null;
  readonly warning: boolean;
}

function unanswered(why: 'unreachable' | 'refused' | 'other'): Omit<WebsiteHint, 'warning'> {
  switch (why) {
    case 'unreachable':
      return { text: 'The osu! website cannot be reached.', action: 'retry' };
    case 'refused':
      return { text: 'The osu! website refused the client id or secret.', action: 'setup' };
    case 'other':
      return { text: 'The osu! website did not answer.', action: 'retry' };
  }
}

function words(section: WebsiteSection, { why, since }: WebsiteLack): WebsiteHint {
  const from = COMES_FROM[section];
  switch (why) {
    case 'notConfigured':
      return { text: from, action: 'setup', warning: false };
    case 'keychainUnavailable':
      return {
        text: `${from} This system offers no keychain to keep the osu! API secret in, so the API cannot be set up here.`,
        action: null,
        warning: false,
      };
    case 'newerFile':
      return {
        text: `${from} ${madeByNewer('The file with your osu! API credentials')}`,
        action: null,
        warning: false,
      };
    case 'unreachable':
    case 'refused':
    case 'other': {
      const { text, action } = unanswered(why);
      const data = since === null ? '' : ` Showing its data of ${websiteDay(since)}.`;
      return { text: `${text}${data}`, action, warning: true };
    }
  }
}

export interface WebsiteLineActions {
  setUp(): void;
  retry(): void;
  readonly retrying: boolean;
}

/** The line of a section that draws `needs`; null when it has none. */
export function websiteHint(
  section: WebsiteSection,
  needs: WebsiteNeeds,
  play: WebsitePlay,
): WebsiteHint | null {
  if (section === 'player' && play.player === 'auto') {
    return needs.untyped === true ? { text: AUTO, action: null, warning: false } : null;
  }
  const lack = websiteLack(needs, play);
  return lack === null ? null : words(section, lack);
}

export interface WebsiteBadge {
  readonly kind: 'setup' | 'old' | 'missing';
  readonly text: string;
  /** What it says on hover; null where the text says all. */
  readonly tip: string | null;
}

function cause(why: MissingReason): string {
  if (why === 'unreachable') return 'The website cannot be reached';
  if (why === 'refused') return 'The osu! website refused the client id or secret';
  return 'The osu! website did not answer';
}

/** The mark for a video that draws `needs`, at time `now`; null when there is none. */
export function websiteBadge(
  needs: WebsiteNeeds,
  play: WebsitePlay,
  now: number,
): WebsiteBadge | null {
  const lack = websiteLack(needs, play);
  if (lack === null) return null;
  const { why, since } = lack;
  if (why === 'notConfigured') return { kind: 'setup', text: 'NO WEBSITE DATA', tip: null };
  if (why === 'keychainUnavailable' || why === 'newerFile') return null;
  if (since === null) {
    const tip = `${cause(why)}, and there is no earlier data of this play.`;
    return { kind: 'missing', text: 'NO WEBSITE DATA', tip };
  }
  const date = new Date(since);
  const day = `${date.getDate()} ${MONTHS[date.getMonth()]!.toUpperCase()}`;
  const year = date.getFullYear() === new Date(now).getFullYear() ? '' : ` ${date.getFullYear()}`;
  return {
    kind: 'old',
    text: `WEBSITE DATA OF ${day}${year}`,
    tip: `${cause(why)}. The preview and the export use its data of ${websiteDay(since)}.`,
  };
}
