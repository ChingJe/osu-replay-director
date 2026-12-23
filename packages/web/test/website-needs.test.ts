/** What a video's clips draw of the website, by their styles and the values typed over. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, beatmapFieldsOf, playerFieldsOf } from '@ord/core';
import type { PlayerOverrides } from '@ord/core';
import { cardClipsOf, styledClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import { beatmapNeeds, ownerOf, playerNeeds, videoNeeds } from '../src/project/website-needs.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { newTimeline } from './project-fixtures.ts';

type StyledClip = ElementClip | SceneClip;

const NOTHING = { player: false, topPlays: false, beatmap: false, boards: [] };
const PAGE = 'https://osu.ppy.sh/beatmapsets/1#osu/101';

/** A new project's time line with only the clips of the kind `what`. */
function only(what: string, change: (clip: StyledClip) => void = () => {}): EditTimeline {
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

const needsOf = (timeline: EditTimeline) => videoNeeds(currentStyles(), timeline, { page: PAGE });

/** Every value of the website the clip's style shows, typed over. */
function typeOver(clip: StyledClip): void {
  const styles = currentStyles();
  const player = playerFieldsOf(styles, ownerOf(clip)).map((field) => [field, null]);
  const beatmap = beatmapFieldsOf(styles, ownerOf(clip)).map((field) => [field, null]);
  Object.assign(clip, {
    player: Object.fromEntries(player.filter(([field]) => field !== 'badges')),
    beatmap: Object.fromEntries(beatmap),
  });
}

describe('what a video draws of the website', () => {
  it('is what the styles of its enabled clips read', () => {
    const board = needsOf(only('leaderboard'));
    expect(board.boards).toHaveLength(1);
    expect(needsOf(only('beatmapCard'))).toMatchObject({ beatmap: true });
    expect(needsOf(only('playerCard'))).toMatchObject({ player: true });
  });

  it('is nothing for a disabled clip or a disabled track', () => {
    const off = only('leaderboard', (clip) => (clip.disabled = true));
    expect(needsOf(off)).toEqual(NOTHING);
    const tracks = only('playerCard');
    for (const track of tracks.video) track.disabled = true;
    expect(needsOf(tracks)).toEqual(NOTHING);
  });

  it('is nothing for a style that reads nothing of the website', () => {
    const plain = only('score');
    expect(needsOf(plain)).toEqual(NOTHING);
  });

  it('is nothing once every value the website gives is typed', () => {
    expect(needsOf(only('beatmapCard', typeOver))).toEqual(NOTHING);
    // Badges and monthly plays of one's own are put on the website's, not in place of them.
    const card = only('playerCard', typeOver);
    const [clip] = cardClipsOf(card);
    const added = playerFieldsOf(currentStyles(), ownerOf(clip!)).some(
      (field) => field === 'badges' || field === 'monthly',
    );
    expect(needsOf(card).player).toBe(added);
  });

  it('asks no board of a board that lists this computer’s replays alone', () => {
    const local = only('leaderboard', (clip) => {
      clip.options = { ...clip.options, scoresFrom: 'local' };
    });
    expect(needsOf(local).boards).toEqual([]);
  });

  it('counts the beatmap’s page where the replay’s files give none', () => {
    const text = only('leaderboard', (clip) => (clip.disabled = true));
    expect(videoNeeds(currentStyles(), text, { page: null })).toEqual(NOTHING);
    expect(beatmapNeeds(currentStyles(), cardClipsOf(text))).toEqual(NOTHING);
  });

  it('asks no board of a card that draws no place', () => {
    const results = only('results');
    const styles = currentStyles();
    expect(videoNeeds(styles, results, { page: PAGE }).boards).toHaveLength(1);
    const drawn = videoNeeds(styles, results, { page: PAGE, drawsPlace: () => false });
    expect(drawn.boards).toEqual([]);
  });
});

describe('what the Player section of some clips draws', () => {
  const clips = () => {
    const timeline = only('playerCard');
    const [first] = cardClipsOf(timeline);
    return [first!, structuredClone(first!)] as const;
  };
  const typed = (player: PlayerOverrides) => {
    const [first] = clips();
    return { ...first, player };
  };

  it('has a line when any of them needs the website', () => {
    const [first, second] = clips();
    first.player = { country: 'NZ' };
    expect(playerNeeds(currentStyles(), [first])).toMatchObject({ player: true, untyped: false });
    expect(playerNeeds(currentStyles(), [first, second])).toMatchObject({
      player: true,
      untyped: true,
    });
  });

  it('is untouched until any player value is typed', () => {
    expect(playerNeeds(currentStyles(), [typed({ name: 'Made Up' })])).toMatchObject({
      player: true,
      untyped: false,
    });
  });

  it('shows nothing of the profile for a style that reads none', () => {
    const [clip] = styledClipsOf(only('score'));
    expect(BUILTIN_STYLES.get(clip!.styleId)?.players ?? []).toEqual([]);
    expect(playerNeeds(currentStyles(), [clip!])).toMatchObject({ player: false, untyped: false });
  });
});
