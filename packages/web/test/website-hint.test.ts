/** The words of the line in the Inspector and of the mark over the monitor, by state and by what is had. */
import { describe, expect, it } from 'vitest';
import type { BoardQuery, OsuApiState } from '@ord/core';
import { DEFAULT_BOARD_QUERY, madeByNewer } from '@ord/core';
import { PerPlay } from '@ord/core/edit';
import type { OnlineReads } from '../src/playback/online-play.ts';
import type { MissingReason, WebsiteRead } from '../src/playback/play-website.ts';
import {
  websiteBadge as badgeOfPlays,
  websiteHint as hintOfPlays,
} from '../src/project/website-hint.ts';
import type { SectionNeeds, WebsitePlay, WebsiteSection } from '../src/project/website-hint.ts';
import { NO_NEEDS } from '../src/project/website-needs.ts';
import type { WebsiteNeeds } from '../src/project/website-needs.ts';

/** The middle of a day in this computer’s zone. */
const day = (year: number, month: number, date: number) =>
  new Date(year, month - 1, date, 12).getTime();
const EARLIER = day(2026, 12, 20);
const NOW = day(2026, 12, 24);

const websiteHint = (sections: readonly SectionNeeds[], play: WebsitePlay, hideUnset?: boolean) =>
  hintOfPlays(sections, new PerPlay(play), hideUnset);
const websiteBadge = (needs: WebsiteNeeds, play: WebsitePlay, now: number) =>
  badgeOfPlays(new PerPlay(needs), new PerPlay(play), now);

const fresh: WebsiteRead<unknown> = { state: 'fresh', value: {}, fetchedAt: NOW };
const none: WebsiteRead<unknown> = { state: 'none', fetchedAt: NOW };
const missing = (reason: MissingReason): WebsiteRead<unknown> => ({ state: 'missing', reason });
const expired = (reason: MissingReason | null, fetchedAt = EARLIER): WebsiteRead<unknown> => ({
  state: 'expired',
  value: {},
  fetchedAt,
  reason,
});

const BOARD: Readonly<BoardQuery> = DEFAULT_BOARD_QUERY;

/** What each section draws. */
const NEEDS: Readonly<Record<WebsiteSection, WebsiteNeeds>> = {
  player: { ...NO_NEEDS, player: true, untyped: true },
  beatmap: { ...NO_NEEDS, beatmap: true },
  board: { ...NO_NEEDS, boards: [BOARD] },
  project: { ...NO_NEEDS, player: true, beatmap: true, boards: [BOARD] },
  youtube: { ...NO_NEEDS, player: true, boards: [BOARD] },
  localBoard: NO_NEEDS,
};

const LOCAL =
  'This leaderboard lists the replays in your library. With the osu! API it lists the scores of the osu! website.';
const NO_DATA = 'No osu! website data';

/** The line of a place with the one section `section`. */
const lineOf = (section: WebsiteSection, needs: WebsiteNeeds, play: WebsitePlay) =>
  websiteHint([{ section, needs }], play);

const COMES_FROM: Readonly<Record<WebsiteSection, string>> = {
  player: 'Country, ranks and pp come from the osu! website.',
  beatmap: 'Status, favourites, plays and the date come from the osu! website.',
  board: 'The leaderboard comes from the osu! website.',
  project: 'Leaderboards, player and beatmap data come from the osu! website.',
  youtube: 'Country and rank come from the osu! website.',
  localBoard: LOCAL,
};

const SECTIONS = (Object.keys(NEEDS) as WebsiteSection[]).filter((name) => name !== 'localBoard');

/** A play whose every part reads `read`. */
function playOf(
  state: OsuApiState | null,
  read: WebsiteRead<unknown> | null,
  more: Partial<WebsitePlay> = {},
): WebsitePlay {
  return {
    state,
    player: 'named',
    reads: { beatmap: read, player: read, topPlays: null } as OnlineReads,
    boardReads: () => [read],
    ...more,
  };
}

describe.each(SECTIONS)('the line of the %s section', (section) => {
  const hint = (play: WebsitePlay) => lineOf(section, NEEDS[section], play);

  it('says where the values come from while the API is not set up', () => {
    const want = { text: NO_DATA, tip: COMES_FROM[section], action: 'setup' };
    expect(hint(playOf('notConfigured', null))).toEqual(want);
    expect(hint(playOf('notConfigured', missing('notConfigured')))).toEqual(want);
  });

  it('says that no keychain keeps the secret, with no button', () => {
    expect(hint(playOf('keychainUnavailable', null))).toEqual({
      text: NO_DATA,
      tip: `${COMES_FROM[section]}\nThis system offers no keychain to keep the osu! API secret in, so the API cannot be set up here.`,
      action: null,
    });
  });

  it('says that a newer version keeps the credentials, with no button', () => {
    expect(hint(playOf('newerFile', null))).toEqual({
      text: NO_DATA,
      tip: `${COMES_FROM[section]}\n${madeByNewer('The file with your osu! API credentials')}`,
      action: null,
    });
  });

  it.each([
    ['unreachable', 'unreachable', 'The osu! website cannot be reached.', 'retry'],
    ['invalidCredentials', 'refused', 'The osu! website refused the client id or secret.', 'setup'],
    ['connected', 'other', 'The osu! website did not answer.', 'retry'],
  ] as const)(
    'says what failed when %s, and dates the data in use',
    (state, reason, text, action) => {
      const tip = COMES_FROM[section];
      expect(hint(playOf(state, missing(reason)))).toEqual({ text, tip, action });
      const dated = `${tip}\nShowing its data of 20 Dec 2026.`;
      expect(hint(playOf(state, expired(reason)))).toEqual({ text, tip: dated, action });
    },
  );

  it('is not there while loading, with fresh data, or where the website has none', () => {
    expect(hint(playOf(null, null))).toBeNull();
    expect(hint(playOf('connected', null))).toBeNull();
    expect(hint(playOf('connected', fresh))).toBeNull();
    expect(hint(playOf('connected', none))).toBeNull();
    // Asked while the API was not set up: it is being asked again.
    expect(hint(playOf('connected', missing('notConfigured')))).toBeNull();
    // Had before the credentials were removed: the picture draws it.
    expect(hint(playOf('notConfigured', fresh))).toBeNull();
  });

  it.each([null, 'notConfigured', 'unreachable'] as const)(
    'is not there, nor the mark, where expired data had before the credentials went is drawn (%s)',
    (reason) => {
      const play = playOf('notConfigured', expired(reason));
      expect(hint(play)).toBeNull();
      expect(websiteBadge(NEEDS[section], play, NOW)).toBeNull();
    },
  );
});

it('marks a video by the play that has nothing before one that has old data', () => {
  const old = playOf('unreachable', expired('unreachable'));
  const nothing = playOf('unreachable', missing('unreachable'));
  const needs = new PerPlay(NEEDS.player, [[2, NEEDS.player]]);
  for (const plays of [new PerPlay(old, [[2, nothing]]), new PerPlay(nothing, [[2, old]])]) {
    expect(badgeOfPlays(needs, plays, NOW)?.kind).toBe('missing');
  }
});

describe('the one line of a place with several sections', () => {
  const all = (['board', 'player', 'beatmap'] as const).map((section) => ({
    section,
    needs: NEEDS[section],
  }));

  it('lists what each lacks in its tip', () => {
    expect(websiteHint(all, playOf('notConfigured', null))).toEqual({
      text: NO_DATA,
      tip: [COMES_FROM.board, COMES_FROM.player, COMES_FROM.beatmap].join('\n'),
      action: 'setup',
    });
  });

  it('names only the sections that lack something, and the oldest date of theirs', () => {
    const reads = {
      beatmap: expired('unreachable', day(2026, 11, 3)),
      player: fresh,
      topPlays: null,
    } as OnlineReads;
    const play = playOf('unreachable', null, { reads, boardReads: () => [expired('unreachable')] });
    expect(websiteHint(all, play)).toEqual({
      text: 'The osu! website cannot be reached.',
      tip: `${COMES_FROM.board}\n${COMES_FROM.beatmap}\nShowing its data of 3 Nov 2026.`,
      action: 'retry',
    });
  });

  it('is there while one section is still loading beside one known to lack something', () => {
    const reads = { beatmap: missing('other'), player: null, topPlays: null } as OnlineReads;
    const play = playOf('connected', null, { reads, boardReads: () => [null] });
    expect(websiteHint(all, play)?.tip).toBe(COMES_FROM.beatmap);
  });

  it('says of Auto’s player in the tip what the button of the others cannot change', () => {
    const play = playOf('notConfigured', null, { player: 'auto' });
    expect(websiteHint(all, play)).toMatchObject({ text: NO_DATA, action: 'setup' });
    expect(websiteHint(all, play)?.tip.split('\n')).toEqual([
      COMES_FROM.board,
      COMES_FROM.beatmap,
      'Auto has no profile on the osu! website. Type the values, or fill in a player.',
    ]);
  });
});

describe('a leaderboard of local replays', () => {
  const hint = (state: OsuApiState | null) => lineOf('localBoard', NO_NEEDS, playOf(state, null));

  it('says what the osu! API adds while it is not set up, and nothing once it is', () => {
    expect(hint('notConfigured')).toEqual({ text: NO_DATA, tip: LOCAL, action: 'setup' });
    for (const state of [null, 'connected', 'unreachable', 'invalidCredentials'] as const) {
      expect(hint(state)).toBeNull();
    }
  });
});

describe('a computer that is not to say it again', () => {
  const hidden = (play: WebsitePlay, section: WebsiteSection = 'board') =>
    websiteHint([{ section, needs: NEEDS[section] }], play, true);

  it.each(['notConfigured', 'keychainUnavailable', 'newerFile'] as const)(
    'has no line where the API is not set up (%s)',
    (state) => {
      expect(hidden(playOf(state, null))).toBeNull();
      expect(hidden(playOf(state, null), 'localBoard')).toBeNull();
    },
  );

  it('still says what a set-up API could not give, and that Auto has no profile', () => {
    expect(hidden(playOf('unreachable', expired('unreachable')))?.action).toBe('retry');
    expect(hidden(playOf('connected', missing('refused')))?.action).toBe('setup');
    const auto = playOf('notConfigured', null, { player: 'auto' });
    expect(hidden(auto, 'player')?.text).toBe('Auto has no profile on the osu! website.');
  });
});

describe('a section that draws nothing of the website', () => {
  it.each(['notConfigured', 'unreachable'] as const)('has no line when %s', (state) => {
    for (const section of SECTIONS) {
      expect(lineOf(section, NO_NEEDS, playOf(state, missing('unreachable')))).toBeNull();
    }
  });
});

describe('a project of Auto', () => {
  it.each(['notConfigured', 'connected', 'unreachable', null] as const)(
    'says of the player that Auto has none, connected or not (%s)',
    (state) => {
      const play = playOf(state, null, { player: 'auto' });
      expect(lineOf('player', NEEDS.player, play)).toEqual({
        text: 'Auto has no profile on the osu! website.',
        tip: 'Type the values, or fill in a player.',
        action: null,
      });
    },
  );

  it('says nothing once a player value is typed', () => {
    const typed = { ...NEEDS.player, untyped: false };
    expect(lineOf('player', typed, playOf('notConfigured', null, { player: 'auto' }))).toBeNull();
  });

  it('counts no profile among what the project lacks', () => {
    const play = playOf('notConfigured', null, { player: 'auto' });
    expect(websiteBadge({ ...NO_NEEDS, player: true, topPlays: true }, play, NOW)).toBeNull();
    expect(lineOf('project', NEEDS.project, play)?.tip).toBe(COMES_FROM.project);
  });
});

describe('a part that is still loading', () => {
  const OTHER: Readonly<BoardQuery> = { ...BOARD, order: 'score' };
  const two = { ...NO_NEEDS, boards: [BOARD, OTHER] };
  /** A play whose first board reads `first`, the other having no answer. */
  const loading = (first: WebsiteRead<unknown> | null) =>
    playOf('unreachable', null, {
      reads: { beatmap: fresh, player: null, topPlays: null } as OnlineReads,
      boardReads: (query) => [query.order === BOARD.order ? first : null],
    });

  it('hides neither the line nor the mark of an old board beside it', () => {
    const play = loading(expired('unreachable'));
    expect(lineOf('board', two, play)?.tip).toContain('Showing its data of 20 Dec 2026.');
    expect(websiteBadge(two, play, NOW)?.kind).toBe('old');
  });

  it('hides no board that is lacking beside one nobody asks for, as of a disabled clip', () => {
    expect(lineOf('board', two, loading(missing('unreachable')))?.text).toBe(
      'The osu! website cannot be reached.',
    );
  });

  it('says nothing while no part is known to be lacking', () => {
    for (const first of [null, fresh]) {
      expect(lineOf('board', two, loading(first))).toBeNull();
      expect(websiteBadge(two, loading(first), NOW)).toBeNull();
    }
    const nothing = playOf('unreachable', null);
    for (const section of SECTIONS) {
      expect(lineOf(section, NEEDS[section], nothing)).toBeNull();
    }
    expect(websiteBadge(NEEDS.project, nothing, NOW)).toBeNull();
  });
});

describe('the date', () => {
  it('is the oldest of what the section uses, once some of it has expired', () => {
    const play = playOf('unreachable', null, {
      reads: {
        beatmap: null,
        player: expired('unreachable', day(2026, 12, 22)),
        topPlays: expired('unreachable', day(2026, 11, 3)),
      } as OnlineReads,
    });
    const needs = { ...NO_NEEDS, player: true, topPlays: true };
    expect(lineOf('player', needs, play)?.tip).toContain('Showing its data of 3 Nov 2026.');
  });

  it('is not of a part the section does not use', () => {
    const play = playOf('unreachable', null, {
      reads: {
        beatmap: expired('unreachable'),
        player: fresh,
        topPlays: null,
      } as OnlineReads,
      boardReads: () => [fresh],
    });
    expect(lineOf('player', NEEDS.player, play)).toBeNull();
    // A board in hand does not stand on how old the beatmap's answer is.
    expect(lineOf('board', NEEDS.board, play)).toBeNull();
  });

  it('of a board that was not asked for is that the beatmap is missing', () => {
    const play = playOf('unreachable', null, {
      reads: { beatmap: missing('unreachable'), player: null, topPlays: null } as OnlineReads,
      boardReads: () => [],
    });
    expect(lineOf('board', NEEDS.board, play)?.text).toBe('The osu! website cannot be reached.');
  });

  it('is not there for a beatmap the website says has no leaderboard', () => {
    const play = playOf('connected', null, {
      reads: { beatmap: none, player: null, topPlays: null } as OnlineReads,
      boardReads: () => [],
    });
    expect(lineOf('board', NEEDS.board, play)).toBeNull();
  });
});

describe('an answer that has aged, which nobody refused', () => {
  const aged = expired(null);

  it.each(SECTIONS)('gives the %s section no line', (section) => {
    expect(lineOf(section, NEEDS[section], playOf('connected', aged))).toBeNull();
  });

  it('gives no mark, and dates no line of a part that is missing', () => {
    expect(websiteBadge(NEEDS.project, playOf('connected', aged), NOW)).toBeNull();
    const reads = { beatmap: missing('unreachable'), player: aged, topPlays: null } as OnlineReads;
    const play = playOf('connected', aged, { reads });
    expect(lineOf('project', NEEDS.project, play)).toEqual({
      text: 'The osu! website cannot be reached.',
      tip: COMES_FROM.project,
      action: 'retry',
    });
  });
});

describe('the mark over the monitor', () => {
  const badge = (play: WebsitePlay, now = NOW) => websiteBadge(NEEDS.project, play, now);

  it('says there is no website data while the API is not set up', () => {
    expect(badge(playOf('notConfigured', null))).toEqual({
      kind: 'setup',
      text: 'NO WEBSITE DATA',
      tip: null,
    });
  });

  it('dates expired data, with the year when it is not this one', () => {
    expect(badge(playOf('unreachable', expired('unreachable')))).toEqual({
      kind: 'old',
      text: 'WEBSITE DATA OF 20 DEC',
      tip: 'The osu! website cannot be reached. The preview and the export use its data of 20 Dec 2026.',
    });
    expect(badge(playOf('unreachable', expired('unreachable')), day(2027, 1, 2))?.text).toBe(
      'WEBSITE DATA OF 20 DEC 2026',
    );
  });

  it('says there is none when nothing was had before', () => {
    expect(badge(playOf('unreachable', missing('unreachable')))).toEqual({
      kind: 'missing',
      text: 'NO WEBSITE DATA',
      tip: 'The osu! website cannot be reached, and there is no earlier data of this play.',
    });
  });

  it.each([
    ['refused', 'The osu! website refused the client id or secret'],
    ['other', 'The osu! website did not answer'],
  ] as const)('begins its tip with the cause (%s)', (reason, cause) => {
    expect(badge(playOf('connected', missing(reason)))?.tip).toBe(
      `${cause}, and there is no earlier data of this play.`,
    );
    expect(badge(playOf('connected', expired(reason)))?.tip).toBe(
      `${cause}. The preview and the export use its data of 20 Dec 2026.`,
    );
  });

  it.each(['keychainUnavailable', 'newerFile'] as const)('is not there where %s', (state) => {
    expect(badge(playOf(state, null))).toBeNull();
  });

  it('is not there while loading or with everything had', () => {
    expect(badge(playOf('connected', null))).toBeNull();
    expect(badge(playOf('connected', fresh))).toBeNull();
  });
});
