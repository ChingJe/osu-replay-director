/** What a video's clips draw of the website, by their styles and the values typed over. */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PACKS,
  BUILTIN_STYLES,
  beatmapFieldsOf,
  newThumbnailDesign,
  playerFieldsOf,
} from '@ord/core';
import type { PlayerOverrides, StyleDefinition, StylePackManifest } from '@ord/core';
import { cardClipsOf, styledClipsOf, styledOwnerOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import {
  beatmapNeeds,
  playerNeeds,
  profileFields,
  videoNeeds,
} from '../src/project/website-needs.ts';
import { currentStyles, setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { thumbnailPlayerNeeds } from '../src/thumbnail/website-places.ts';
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
  const player = playerFieldsOf(styles, styledOwnerOf(clip, 'horizontal')).map((field) => [
    field,
    null,
  ]);
  const beatmap = beatmapFieldsOf(styles, styledOwnerOf(clip, 'horizontal')).map((field) => [
    field,
    null,
  ]);
  Object.assign(clip, {
    player: Object.fromEntries(player),
    beatmap: Object.fromEntries(beatmap),
  });
}

/** A picture of the user's, whatever it is. */
const OWN_PICTURE = {} as NonNullable<PlayerOverrides['avatar']>;

const profileStyles = BUILTIN_STYLES.styles.filter((style) => (style.players?.length ?? 0) > 0);

/** A clip drawn in `style`, every value of the player it shows typed over. */
function typedClip(style: StyleDefinition): StyledClip {
  const card = ['playerCard', 'beatmapCard', 'results'].includes(style.type);
  const clip = {
    ...(card ? { kind: 'scene', scene: style.type } : { kind: 'element', type: style.type }),
    styleId: style.id,
    options: {},
  } as StyledClip;
  typeOver(clip);
  return clip;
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
    expect(needsOf(only('playerCard', typeOver))).toEqual(NOTHING);
  });

  it('is still the pictures of a board’s rows once the player’s own picture is chosen', () => {
    const faces = only('leaderboard', (clip) => {
      clip.styleId = 'builtin:leaderboard.arc';
      clip.player = { avatar: OWN_PICTURE };
    });
    expect(needsOf(faces).player).toBe(true);
    expect(playerNeeds(currentStyles(), styledClipsOf(faces), 'horizontal').player).toBe(false);
  });

  it('counts the best scores a card lists, which no field of its Player section has', () => {
    const card = only('results', typeOver);
    expect(needsOf(card)).toMatchObject({ player: false, topPlays: true });
    expect(playerNeeds(currentStyles(), cardClipsOf(card), 'horizontal')).toMatchObject({
      player: false,
      topPlays: false,
    });
  });

  it.each([
    ['cover', ['cover']],
    ['badges', ['badges']],
    ['playCount', ['monthly']],
    ['facts', ['accuracy', 'playCount', 'playTime', 'level']],
  ] as const)('leaves out what the player card’s option %s switches off', (option, fields) => {
    for (const style of profileStyles.filter(({ type }) => type === 'playerCard')) {
      expect(style.options.map((spec) => spec.key)).toContain(option);
      const clip = typedClip(style);
      for (const field of fields) delete clip.player![field];
      expect(playerNeeds(currentStyles(), [clip], 'horizontal').player).toBe(true);
      clip.options = { [option]: false };
      expect(playerNeeds(currentStyles(), [clip], 'horizontal').player).toBe(false);
    }
  });

  const playerInfoSets = profileStyles.filter(
    ({ type, options }) => type === 'playerInfo' && options.some(({ key }) => key === 'ranks'),
  );

  it.each([
    ['ranks', ['globalRank', 'countryRank', 'country']],
    ['country', ['country']],
  ] as const)('leaves out what Player info’s option %s switches off', (option, fields) => {
    expect(playerInfoSets.length).toBeGreaterThan(1);
    for (const style of playerInfoSets) {
      const clip = typedClip(style);
      const shown = playerFieldsOf(currentStyles(), styledOwnerOf(clip, 'horizontal'));
      const hidden = fields.filter((field) => shown.includes(field));
      // A vertical style has neither a country nor the option for one.
      if (hidden.length === 0) continue;
      for (const field of hidden) delete clip.player![field];
      expect(playerNeeds(currentStyles(), [clip], 'horizontal').player).toBe(true);
      clip.options = { [option]: false };
      expect(playerNeeds(currentStyles(), [clip], 'horizontal').player).toBe(false);
    }
  });

  it('takes an option for switched off only where the clip did it and its style has the option', () => {
    const { root } = BUILTIN_PACKS.find((pack) => pack.manifest.type === 'playerInfo')!.manifest;
    const params = [{ key: 'ranks', kind: 'boolean', label: 'Bold', default: false }];
    const id = 'own:playerInfo.mine';
    const own = { formatVersion: 5, name: 'Own', version: '1.0.0', author: 'Me', params, root };
    const manifest = { ...own, id, type: 'playerInfo' } as unknown as StylePackManifest;
    setInstalledPacks([{ sha256: 'c'.repeat(64), manifest, needs: [] }]);
    const style = currentStyles().get(id)!;
    expect(style.options).toMatchObject([{ key: 'ranks', default: false }]);
    const clip = typedClip(style);
    for (const [field, left] of [
      ['globalRank', {}],
      ['country', { country: false }],
    ] as const) {
      const { [field]: _, ...player } = clip.player!;
      const one = { ...clip, player, options: left } as StyledClip;
      expect(playerNeeds(currentStyles(), [one], 'horizontal').player).toBe(true);
    }
    setInstalledPacks([]);
  });

  it('counts what the fallback of a style that is gone draws, whatever its options were', () => {
    for (const [type, off, field] of [
      ['playerInfo', { ranks: false, country: false }, 'globalRank'],
      ['playerCard', { facts: false }, 'accuracy'],
    ] as const) {
      const style = profileStyles.find((one) => one.type === type)!;
      const clip = { ...typedClip(style), styleId: `gone:${type}.old`, options: off } as StyledClip;
      delete clip.player![field];
      expect(playerNeeds(currentStyles(), [clip], 'horizontal').player).toBe(true);
    }
  });

  it('needs nothing of a Player info with its ranks, country and picture off', () => {
    for (const style of playerInfoSets) {
      const clip = typedClip(style);
      delete clip.player;
      clip.options = { ranks: false, country: false, avatar: false };
      expect(playerNeeds(currentStyles(), [clip], 'horizontal')).toMatchObject({
        player: false,
        untyped: false,
      });
      clip.options = { ranks: false, country: false };
      expect(playerNeeds(currentStyles(), [clip], 'horizontal').player).toBe(true);
    }
  });

  it('asks for no best scores of a results card that lists none', () => {
    const off = only('results', (clip) => {
      typeOver(clip);
      clip.options = { ...clip.options, topPlays: false };
    });
    expect(needsOf(off)).toMatchObject({ player: false, topPlays: false });
  });

  it('leaves a clip whose pictures are switched off to nobody’s typing', () => {
    const clip = {
      kind: 'element',
      type: 'health',
      styleId: 'builtin:health.avatar',
      options: {},
    } as unknown as StyledClip;
    expect(playerNeeds(currentStyles(), [clip], 'horizontal').untyped).toBe(true);
    clip.options = { avatar: false };
    expect(playerNeeds(currentStyles(), [clip], 'horizontal')).toMatchObject({
      player: false,
      untyped: false,
    });
  });

  it('counts the pass rate a style reads, which no field has', () => {
    const builtin = BUILTIN_PACKS.find(
      ({ manifest }) => manifest.id === 'builtin:beatmapCard.arc',
    )!;
    const root = [{ type: 'text', id: 'rate', text: '{beatmap.passRate.text}' }];
    const manifest = {
      ...builtin.manifest,
      id: 'test:beatmapCard.rate',
      root,
    } as StylePackManifest;
    setInstalledPacks([{ sha256: 'b'.repeat(64), manifest, needs: [] }]);
    const card = only('beatmapCard', (clip) => (clip.styleId = manifest.id));
    expect(needsOf(card).beatmap).toBe(true);
    expect(beatmapNeeds(currentStyles(), cardClipsOf(card), 'horizontal').beatmap).toBe(false);
    setInstalledPacks([]);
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
    expect(beatmapNeeds(currentStyles(), cardClipsOf(text), 'horizontal')).toEqual(NOTHING);
  });

  it.each([
    ['a card', 'results', 'results', 'builtin:results.arc'],
    ['a text that writes the place', 'leaderboard', 'text', 'builtin:text.plain'],
    ['an information bar', 'leaderboard', 'mapInfo', 'builtin:mapInfo.broadcast'],
  ] as const)('asks no board of %s whose place is typed', (_, from, type, styleId) => {
    const timeline = only(from, (clip) => {
      if (clip.kind === 'element') Object.assign(clip, { type, styleId, options: {} });
      if (type === 'text') clip.options = { text: '#{rank}' };
    });
    expect(needsOf(timeline).boards).toHaveLength(1);
    for (const clip of styledClipsOf(timeline)) clip.player = { place: 3 };
    expect(needsOf(timeline).boards).toEqual([]);
  });

  it('asks a leaderboard’s board whatever place is typed, for its rows', () => {
    const vertical = only('leaderboard', (clip) => {
      clip.styleId = 'builtin:leaderboard.arc-vertical';
      clip.player = { place: 3 };
    });
    expect(needsOf(vertical).boards).toHaveLength(1);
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
    expect(playerNeeds(currentStyles(), [first], 'horizontal')).toMatchObject({
      player: true,
      untyped: false,
    });
    expect(playerNeeds(currentStyles(), [first, second], 'horizontal')).toMatchObject({
      player: true,
      untyped: true,
    });
  });

  it('is untouched until any player value is typed', () => {
    expect(playerNeeds(currentStyles(), [typed({ name: 'Made Up' })], 'horizontal')).toMatchObject({
      player: true,
      untyped: false,
    });
  });

  it('has styles of every type that reads the profile to try', () => {
    expect(new Set(profileStyles.map((style) => style.type))).toEqual(
      new Set([
        'playerCard',
        'beatmapCard',
        'results',
        'thumbnail',
        'leaderboard',
        'mapInfo',
        'playerInfo',
        'health',
      ]),
    );
  });

  it.each(profileStyles.filter((style) => style.type !== 'thumbnail'))(
    'lacks nothing once every field of $id is typed',
    (style) => {
      expect(playerNeeds(currentStyles(), [typedClip(style)], 'horizontal')).toMatchObject({
        player: false,
        topPlays: false,
        untyped: false,
      });
    },
  );

  it.each(profileStyles.filter((style) => style.type === 'thumbnail'))(
    'lacks nothing once every value of $id is typed',
    ({ id }) => {
      const design = {
        ...newThumbnailDesign(),
        styleId: id,
        player: { avatar: OWN_PICTURE, country: null },
      };
      expect(thumbnailPlayerNeeds(design)).toMatchObject({ player: false, untyped: false });
    },
  );

  it('shows nothing of the profile for a style that reads none', () => {
    const [clip] = styledClipsOf(only('score'));
    expect(BUILTIN_STYLES.get(clip!.styleId)?.players ?? []).toEqual([]);
    expect(playerNeeds(currentStyles(), [clip!], 'horizontal')).toMatchObject({
      player: false,
      untyped: false,
    });
  });
});

describe('a clip filled with a player’s badges and months', () => {
  const card = (player: PlayerOverrides): StyledClip => {
    const clip = structuredClone(styledClipsOf(only('playerCard'))[0]!);
    clip.player = player;
    return clip;
  };

  it('lacks nothing of the two, with or without entries of its own', () => {
    const marked = card({ ownBadgesOnly: true, ownMonthlyOnly: true });
    const lacked = profileFields(currentStyles(), marked, 'horizontal');
    expect(lacked).toContain('pp');
    expect(lacked).not.toContain('badges');
    expect(lacked).not.toContain('monthly');
    const typed = card({ monthly: { '2025-01': 1 } });
    expect(profileFields(currentStyles(), typed, 'horizontal')).toContain('monthly');
  });

  it('asks nothing of the website once every other value is typed too', () => {
    const clip = card({});
    typeOver(clip);
    for (const field of ['badges', 'monthly'] as const) delete clip.player![field];
    expect(playerNeeds(currentStyles(), [clip], 'horizontal').player).toBe(true);
    Object.assign(clip.player!, { ownBadgesOnly: true, ownMonthlyOnly: true });
    expect(playerNeeds(currentStyles(), [clip], 'horizontal').player).toBe(false);
  });
});
