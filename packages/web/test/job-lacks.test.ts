/** What a job is said to lack of the website (`jobLacks`), by what its video draws. Every name is made up. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, beatmapFieldsOf, playerFieldsOf, rowIdOfScore } from '@ord/core';
import type { ExportOnline, OsuUser, PlayerOverrides, TopPlays } from '@ord/core';
import { cardClipsOf, styledClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import { SAMPLE_USER, sampleScore } from '../../../test-support/scene-data.ts';
import { jobLacks } from '../src/export/job-lacks.ts';
import type { JobReads } from '../src/export/job-lacks.ts';
import { NO_ONLINE } from '../src/playback/online-play.ts';
import type { WebsiteRead } from '../src/playback/play-website.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { contextFor, pairOf } from './clip-independence-pairs.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

const PLAYER = 'The player’s data is missing: its request to the osu! website failed.';
const BEST = 'The player’s best scores are missing: their request to the osu! website failed.';
const BEATMAP = 'The beatmap’s data is missing: its request to the osu! website failed.';
const BOARD = 'The leaderboard is missing: its requests to the osu! website failed.';
const INCOMPLETE =
  'The leaderboard is incomplete: some of its requests to the osu! website failed.';
const AVATARS = 'Some profile pictures could not be downloaded: drawn with the players’ initials.';
const PICTURES = 'Some covers or badges could not be downloaded: the cards are drawn without them.';

const LOST: WebsiteRead<never> = { state: 'missing', reason: 'unreachable' };
const COVER = 'https://assets.ppy.sh/user-profile-covers/7/made-up.jpeg';
const BADGE = 'https://assets.ppy.sh/profile-badges/made-up.png';
/** A picture of the user's, whatever it is. */
const OWN = {} as NonNullable<PlayerOverrides['cover']>;
const FACE = 'https://a.ppy.sh/77?1.png';
const USER: OsuUser = {
  ...SAMPLE_USER,
  coverUrl: COVER,
  badges: 1,
  badgeList: [{ imageUrl: BADGE, description: 'Made up' }],
};
const MAP_COVER = 'https://assets.ppy.sh/beatmaps/101/covers/card.jpg';
const TOP = {
  ...sampleScore(800, { beatmapId: 1 }),
  beatmap: { title: 'T', version: 'V', coverUrl: MAP_COVER },
};
const RIVAL = sampleScore(700, { userId: 77, username: 'Fake Rival', beatmapId: 1 });
const WITH_FACE = { ...RIVAL, user: { ...RIVAL.user, avatarUrl: FACE } };

type StyledClip = ElementClip | SceneClip;

/** The time line of a new project with only its results card or its leaderboard, as `change` leaves it. */
function only(
  what: 'results' | 'leaderboard',
  change: (clip: StyledClip) => void = () => {},
): EditTimeline {
  const timeline = structuredClone(newTimeline());
  for (const track of timeline.video) {
    track.clips = track.clips.filter(
      (clip) =>
        (clip.kind === 'scene' && clip.scene === what) ||
        (clip.kind === 'element' && clip.type === what),
    );
  }
  styledClipsOf(timeline).forEach(change);
  return timeline;
}

function lacksOf(
  timeline: EditTimeline,
  reads: Partial<Omit<JobReads, 'lostPictures'>>,
  more: { lost?: string[]; online?: Partial<ExportOnline>; page?: string } = {},
): string[] {
  return jobLacks(
    { timeline, online: { ...NO_ONLINE, ...more.online }, page: more.page ?? '' },
    { beatmap: null, player: null, topPlays: null, ...reads, lostPictures: new Set(more.lost) },
  );
}

const ownerOf = (clip: StyledClip) => ({
  type: clip.kind === 'scene' ? clip.scene : clip.type,
  styleId: clip.styleId,
  options: clip.options,
});

/** Every field the card draws of the player and the beatmap typed over. */
function typeOver(clip: StyledClip): void {
  const styles = currentStyles();
  const player = playerFieldsOf(styles, ownerOf(clip)).map((field) => [field, null]);
  const beatmap = beatmapFieldsOf(styles, ownerOf(clip)).map((field) => [field, null]);
  Object.assign(clip, {
    player: Object.fromEntries(player.filter(([field]) => field !== 'badges')),
    beatmap: Object.fromEntries(beatmap),
  });
}

describe('what a job lacks', () => {
  it('is what its video draws, and nothing that no part of it draws', () => {
    const all = { beatmap: LOST, player: LOST, topPlays: LOST };
    expect(lacksOf(only('results'), all)).toEqual(expect.arrayContaining([PLAYER, BEST]));
    const nothing = only('results', (clip) => (clip.disabled = true));
    expect(lacksOf(nothing, all)).toEqual([]);
    const off = only('results');
    for (const track of off.video) track.disabled = true;
    expect(lacksOf(off, all)).toEqual([]);
    const plain = only('leaderboard', (clip) => (clip.styleId = 'builtin:leaderboard.classic'));
    expect(lacksOf(plain, all)).toEqual([]);
  });

  it.each(['notConfigured', 'keychainUnavailable', 'newerFile'] as const)(
    'is nothing where the osu! API is %s, or the website has none',
    (reason) => {
      const missing = { state: 'missing', reason } as const;
      const all = { beatmap: missing, player: missing, topPlays: missing };
      expect(lacksOf(only('results'), all)).toEqual([]);
      const none = { state: 'none', fetchedAt: 0 } as const;
      expect(lacksOf(only('results'), { beatmap: none, player: none })).toEqual([]);
    },
  );

  it('is not what a clip has a value of its own for', () => {
    const lost = { player: LOST, beatmap: LOST };
    expect(lacksOf(newTimeline(), lost)).toEqual([PLAYER, BEATMAP]);
    const typed = structuredClone(newTimeline());
    styledClipsOf(typed).forEach(typeOver);
    expect(lacksOf(typed, { beatmap: LOST })).toEqual([]);
  });

  it('is the beatmap of a text that writes its page, unless its file says it', () => {
    const text = only('leaderboard', (clip) =>
      Object.assign(clip, {
        type: 'text',
        styleId: 'builtin:text.plain',
        options: { text: 'From {beatmap_url}' },
      }),
    );
    expect(lacksOf(text, { beatmap: LOST })).toEqual([BEATMAP]);
    expect(lacksOf(text, { beatmap: LOST }, { page: 'https://osu.ppy.sh/beatmapsets/1' })).toEqual(
      [],
    );
  });

  it('is a leaderboard without any scores, or with fewer than it should list', () => {
    const board = { filter: '', order: null, limits: [] };
    const missing = { ...board, scores: null, incomplete: true };
    const part = { ...board, scores: [], incomplete: true };
    const none = { ...board, scores: null, incomplete: false };
    const lacks = (boards: ExportOnline['boards']) =>
      lacksOf(only('leaderboard'), {}, { online: { boards } });
    expect(lacks([missing])).toEqual([BOARD]);
    expect(lacks([part])).toEqual([INCOMPLETE]);
    expect(lacks([missing, part, missing])).toEqual([BOARD, INCOMPLETE]);
    expect(lacks([none])).toEqual([]);
  });

  it('is the profile pictures of the players that are drawn', () => {
    const boards = [
      { filter: '', order: null, scores: [WITH_FACE], incomplete: false, limits: [] },
    ];
    const drawn = (avatars: boolean) =>
      only('leaderboard', (clip) => {
        clip.styleId = 'builtin:leaderboard.arc';
        clip.options = { avatars };
      });
    expect(lacksOf(drawn(true), {}, { online: { boards }, lost: [FACE] })).toEqual([AVATARS]);
    expect(lacksOf(drawn(true), {}, { online: { boards }, lost: [COVER] })).toEqual([]);
    expect(lacksOf(drawn(false), {}, { online: { boards }, lost: [FACE] })).toEqual([]);
  });

  it('is the covers and badges its cards draw', () => {
    const player = { ...USER, avatarUrl: FACE };
    const online = { player, topPlays: [TOP] };
    const lacks = (timeline: EditTimeline, lost: string) =>
      lacksOf(timeline, {}, { online, lost: [lost] });
    const profile = (own: PlayerOverrides = {}) => {
      const { timeline } = pairOf(
        newTimeline(),
        contextFor(BUILTIN_STYLES, FACTS),
        'scene:playerCard',
        null,
      );
      const cards = cardClipsOf(timeline).filter((card) => card.scene === 'playerCard');
      for (const card of cards) card.player = own;
      const video = timeline.video.map((track) => ({
        ...track,
        clips: track.clips.filter((clip) => clip.kind === 'scene' && cards.includes(clip)),
      }));
      return { ...timeline, video };
    };
    expect(lacks(profile(), COVER)).toEqual([PICTURES]);
    expect(lacks(profile({ cover: OWN }), COVER)).toEqual([]);
    expect(lacks(profile(), BADGE)).toEqual([PICTURES]);
    expect(lacks(profile({ badges: { removed: [BADGE], added: [] } }), BADGE)).toEqual([]);
    expect(lacks(profile(), FACE)).toEqual([AVATARS]);
    expect(lacks(profile({ avatar: OWN }), FACE)).toEqual([]);

    const results = (edits: TopPlays['edits']) =>
      only('results', (clip) => {
        if (clip.kind === 'scene') clip.topPlays = { edits, added: [] };
      });
    const row = rowIdOfScore(TOP);
    expect(lacks(results({}), MAP_COVER)).toEqual([PICTURES]);
    expect(lacks(results({ [row]: { shown: false } }), MAP_COVER)).toEqual([]);
    expect(lacks(results({}), COVER)).toEqual([]);
  });
});
