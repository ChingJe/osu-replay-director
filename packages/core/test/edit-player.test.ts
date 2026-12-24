/**
 * The player values of a clip (`setPlayer`, `setPlayerPictures`, `resetPlayer`): each clip's own, offered by its style,
 * kept through a split, not kept by a layout preset, stored in a shape the check accepts, counted
 * as a use of the picture's file, and leaving a clip that has none drawn as it always was.
 */
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { describe, expect, it } from 'vitest';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { lookKey, styleKey } from '../src/edit/clip-look.ts';
import type { EditTimeline, ElementClip, SceneClip } from '../src/edit/edit-timeline.ts';
import { assetUses, removeAssetUses } from '../src/edit/index.ts';
import { newElementLook } from '../src/edit/element-look.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { clipsShowingPlayer } from '../src/edit/player-clips.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { jobAssetHashes } from '../src/style-packs/style-assets.ts';
import {
  checkThumbnailDesign,
  keptThumbnailDesign,
  thumbnailAssetHashes,
} from '../src/thumbnail/check-design.ts';
import { thumbnailData } from '../src/thumbnail/thumbnail-data.ts';
import type { ThumbnailFacts } from '../src/thumbnail/thumbnail-data.ts';
import { newThumbnailDesign, withoutPlayValues } from '../src/edit/thumbnail-edit.ts';
import type { PlayerOverrides } from '../src/styles/player-overrides.ts';
import { clipOf, ok, refused } from './edit-ops-fixtures.ts';
import { background, element, scene, timeline, videoTrack } from './edit-fixtures.ts';

const PICTURE = 'b'.repeat(64);
const FILE = { sha256: PICTURE, type: 'png' as const, name: 'me.png' };
const OWN = { asset: FILE, frame: { x: 0.5, y: 0, scale: 2 } };

/** Two player tags (A and B, in the same style), a results card and a clip that shows no player. */
function scenario(): EditTimeline {
  return timeline({
    video: [
      videoTrack('tags', [
        element('a', 'playerInfo', 0, 4000),
        element('b', 'playerInfo', 4000, 4000),
      ]),
      videoTrack('counter', [element('pp', 'pp', 0, 8000)]),
      videoTrack('cards', [scene('card', 9000, 3000, { scene: 'results' })]),
    ],
  });
}

const playerOf = (tl: EditTimeline, id: string): PlayerOverrides | undefined =>
  (clipOf(tl, id) as ElementClip | SceneClip).player;

describe('setPlayer', () => {
  it('sets a value on the clips named and on no other', () => {
    const result = ok(scenario(), {
      op: 'setPlayer',
      clips: ['a'],
      field: 'name',
      value: 'Someone',
    });
    expect(playerOf(result.timeline, 'a')).toEqual({ name: 'Someone' });
    expect(playerOf(result.timeline, 'b')).toBeUndefined();
    expect(playerOf(result.timeline, 'card')).toBeUndefined();
    expect(result.label).toBe('Player name of Player info');
  });

  it('sets it on every selected clip that shows the field, each its own copy', () => {
    const result = ok(scenario(), {
      op: 'setPlayer',
      clips: ['a', 'b', 'pp', 'card'],
      field: 'avatar',
      value: OWN,
    });
    // The pp element draws no player, so it has no field to set.
    expect(playerOf(result.timeline, 'pp')).toBeUndefined();
    for (const id of ['a', 'b', 'card'])
      expect(playerOf(result.timeline, id)).toEqual({ avatar: OWN });
    const a = playerOf(result.timeline, 'a')!.avatar!;
    const b = playerOf(result.timeline, 'b')!.avatar!;
    expect(a).not.toBe(b);
    // Editing one clip's framing later changes no other.
    const again = ok(result.timeline, {
      op: 'setPlayer',
      clips: ['a'],
      field: 'avatar',
      value: { ...OWN, frame: { x: -1, y: 1, scale: 3 } },
    });
    expect(playerOf(again.timeline, 'b')).toEqual({ avatar: OWN });
  });

  it('writes a field only to the clips whose style shows it', () => {
    // A place is the results card's: a player tag has none to show.
    const result = ok(scenario(), {
      op: 'setPlayer',
      clips: ['a', 'card'],
      field: 'place',
      value: 4,
    });
    expect(playerOf(result.timeline, 'a')).toBeUndefined();
    expect(playerOf(result.timeline, 'card')).toEqual({ place: 4 });
  });

  it('refuses a clip that shows none of the field, a value that is not one, and a clip that is not there', () => {
    expect(
      refused(scenario(), { op: 'setPlayer', clips: ['pp'], field: 'name', value: 'x' }),
    ).toMatch(/does not show/);
    expect(
      refused(scenario(), { op: 'setPlayer', clips: ['a'], field: 'globalRank', value: 0 }),
    ).toBeTruthy();
    expect(
      refused(scenario(), { op: 'setPlayer', clips: ['a'], field: 'country', value: 'fi' }),
    ).toBeTruthy();
    expect(
      refused(scenario(), { op: 'setPlayer', clips: ['gone'], field: 'name', value: 'x' }),
    ).toBeTruthy();
  });

  it('keeps a value of none: a country and a rank of null are values', () => {
    const result = ok(scenario(), { op: 'setPlayer', clips: ['a'], field: 'country', value: null });
    expect(playerOf(result.timeline, 'a')).toEqual({ country: null });
  });
});

describe('setPlayerPictures', () => {
  const OTHER = { sha256: 'c'.repeat(64), type: 'png' as const, name: 'other.png' };

  it('gives each clip the picture and framing named for it, and no other clip anything', () => {
    const result = ok(scenario(), {
      op: 'setPlayerPictures',
      field: 'avatar',
      pictures: [
        { clip: 'a', value: { asset: FILE, frame: { x: 0.5, y: 0, scale: 2 } } },
        { clip: 'card', value: { asset: OTHER, frame: { x: -1, y: 0.25, scale: 1.5 } } },
      ],
    });
    expect(playerOf(result.timeline, 'a')).toEqual({
      avatar: { asset: FILE, frame: { x: 0.5, y: 0, scale: 2 } },
    });
    expect(playerOf(result.timeline, 'card')).toEqual({
      avatar: { asset: OTHER, frame: { x: -1, y: 0.25, scale: 1.5 } },
    });
    expect(playerOf(result.timeline, 'b')).toBeUndefined();
    expect(result.label).toBe('Player picture of 2 clips');
    // The names the clips keep are not touched.
    const named = ok(result.timeline, { op: 'setPlayer', clips: ['a'], field: 'name', value: 'N' });
    expect(playerOf(named.timeline, 'a')).toMatchObject({ name: 'N', avatar: { asset: FILE } });
  });

  it('is one edit: every clip changes together, and a refusal changes none', () => {
    const base = ok(scenario(), {
      op: 'setPlayer',
      clips: ['a', 'b'],
      field: 'avatar',
      value: OWN,
    }).timeline;
    expect(
      refused(base, {
        op: 'setPlayerPictures',
        field: 'avatar',
        pictures: [
          { clip: 'a', value: { asset: FILE, frame: { x: 0, y: 0, scale: 1 } } },
          { clip: 'b', value: { asset: FILE, frame: { x: 0, y: 0, scale: 9 } } },
        ],
      }),
    ).toMatch(/Not a valid value/);
    expect(playerOf(base, 'a')).toEqual({ avatar: OWN });
  });

  it('leaves a clip whose style shows no picture as it is, and refuses when none does', () => {
    const result = ok(scenario(), {
      op: 'setPlayerPictures',
      field: 'avatar',
      pictures: [
        { clip: 'card', value: OWN },
        { clip: 'pp', value: OWN },
      ],
    });
    expect(playerOf(result.timeline, 'pp')).toBeUndefined();
    expect(playerOf(result.timeline, 'card')).toEqual({ avatar: OWN });
    expect(
      refused(scenario(), {
        op: 'setPlayerPictures',
        field: 'avatar',
        pictures: [{ clip: 'pp', value: OWN }],
      }),
    ).toMatch(/does not show/);
    expect(
      refused(scenario(), { op: 'setPlayerPictures', field: 'avatar', pictures: [] }),
    ).toBeTruthy();
  });
});

describe('resetPlayer', () => {
  const typed = (): EditTimeline => {
    let tl = scenario();
    for (const [field, value] of [
      ['name', 'Someone'],
      ['country', 'FI'],
    ] as const) {
      tl = ok(tl, { op: 'setPlayer', clips: ['a', 'b'], field, value }).timeline;
    }
    return tl;
  };

  it('gives the data’s value back for the fields named, on the clips named only', () => {
    const result = ok(typed(), { op: 'resetPlayer', clips: ['a'], fields: ['name'] });
    expect(playerOf(result.timeline, 'a')).toEqual({ country: 'FI' });
    expect(playerOf(result.timeline, 'b')).toEqual({ name: 'Someone', country: 'FI' });
  });

  it('leaves no `player` on a clip with no value of its own left, and gives all back without fields', () => {
    const once = ok(typed(), { op: 'resetPlayer', clips: ['a'], fields: ['name', 'country'] });
    expect(clipOf(once.timeline, 'a')).not.toHaveProperty('player');
    const all = ok(typed(), { op: 'resetPlayer', clips: ['a', 'b'] });
    expect(clipOf(all.timeline, 'a')).not.toHaveProperty('player');
    expect(clipOf(all.timeline, 'b')).not.toHaveProperty('player');
  });
});

describe('a clip that has no player values', () => {
  it('has the key of its style, options and theme alone, and one with values has another', () => {
    const clip = element('a', 'playerInfo', 0, 100);
    const plain = styleKey(clip);
    expect(lookKey(clip)).toBe(plain);
    expect(lookKey({ ...clip, player: undefined })).toBe(plain);
    expect(lookKey({ ...clip, player: { name: 'x' } })).not.toBe(plain);
    // The order the fields were typed in does not matter.
    expect(lookKey({ ...clip, player: { name: 'x', country: 'FI' } })).toBe(
      lookKey({ ...clip, player: { country: 'FI', name: 'x' } }),
    );
  });

  it('is a new clip made from the look of its type', () => {
    expect(newElementLook('playerInfo')).not.toHaveProperty('player');
  });

  it('is stored as a time line of 0.2.3 stores it: valid and with no `player` key', () => {
    const tl = scenario();
    expect(JSON.stringify(tl)).not.toContain('player"');
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toBeNull();
  });
});

describe('the stored shape', () => {
  it('is accepted when it is values of the kinds the fields take', () => {
    const tl = scenario();
    (clipOf(tl, 'a') as ElementClip).player = {
      name: 'x',
      avatar: OWN,
      country: null,
      globalRank: 5,
    };
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toBeNull();
  });

  it.each([
    ['an empty set', {}],
    ['a field that is not one', { nickname: 'x' }],
    ['a rank that is not whole', { globalRank: 1.5 }],
    [
      'a picture of a kind that is not a picture',
      { avatar: { asset: { ...FILE, type: 'mp4' }, frame: OWN.frame } },
    ],
  ])('is refused: %s', (_what, player) => {
    const tl = scenario();
    (clipOf(tl, 'a') as ElementClip).player = player as PlayerOverrides;
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toMatch(/player/);
  });

  it('is refused on a clip that is not an element or a card', () => {
    const tl = timeline({ video: [videoTrack('back', [background('bg', 0, 1000)])] });
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toBeNull();
    (clipOf(tl, 'bg') as unknown as { player: PlayerOverrides }).player = { name: 'x' };
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).not.toBeNull();
  });
});

describe('a split', () => {
  it('copies the player values to both halves, which then change on their own', () => {
    const typed = ok(scenario(), {
      op: 'setPlayer',
      clips: ['a'],
      field: 'avatar',
      value: OWN,
    }).timeline;
    const split = ok(typed, { op: 'split', clips: ['a'], at: 2000, alone: false });
    const halves = split.timeline.video[0]!.clips.filter(
      (clip) => clip.kind === 'element' && clip.type === 'playerInfo',
    );
    const [first, second] = halves.filter((clip) => clip.start < 4000) as ElementClip[];
    expect(first!.player).toEqual({ avatar: OWN });
    expect(second!.player).toEqual({ avatar: OWN });
    expect(first!.player!.avatar).not.toBe(second!.player!.avatar);
    const changed = ok(split.timeline, {
      op: 'setPlayer',
      clips: [first!.id],
      field: 'name',
      value: 'Only the first',
    });
    expect(playerOf(changed.timeline, second!.id)).toEqual({ avatar: OWN });
  });
});

describe('a layout preset', () => {
  it('does not keep the player values when it is saved', () => {
    const typed = ok(scenario(), {
      op: 'setPlayer',
      clips: ['a'],
      field: 'name',
      value: 'Someone',
    }).timeline;
    expect(JSON.stringify(layoutPresetTracksOf(typed, 20))).not.toContain('Someone');
    expect(JSON.stringify(layoutPresetTracksOf(typed, 20))).not.toContain('"player"');
  });

  it('is saved the same whether or not the clips have values', () => {
    const typed = ok(scenario(), {
      op: 'setPlayer',
      clips: ['a'],
      field: 'name',
      value: 'Someone',
    }).timeline;
    expect(JSON.stringify(layoutPresetTracksOf(typed, 20))).toBe(
      JSON.stringify(layoutPresetTracksOf(scenario(), 20)),
    );
  });
});

describe('clips that show the player', () => {
  it('are the elements and cards whose style reads a player value', () => {
    expect(clipsShowingPlayer(scenario(), BUILTIN_STYLES).map((clip) => clip.id)).toEqual([
      'a',
      'b',
      'card',
    ]);
  });
});

describe('the pictures of the player are uses of their file', () => {
  const typed = (): EditTimeline => {
    let tl = scenario();
    tl = ok(tl, { op: 'setPlayer', clips: ['a', 'card'], field: 'avatar', value: OWN }).timeline;
    return tl;
  };

  it('is counted in the files an export job carries', () => {
    const hashes = jobAssetHashes(
      {
        clips: typed().video.flatMap((track) =>
          track.clips.flatMap((clip) =>
            clip.kind === 'element' || clip.kind === 'scene' ? [clip] : [],
          ),
        ),
      },
      BUILTIN_STYLES,
    );
    expect(hashes.has(PICTURE)).toBe(true);
    expect(jobAssetHashes({ clips: [] }, BUILTIN_STYLES).has(PICTURE)).toBe(false);
  });

  it('is cleared from the clips when the file is taken out, which show the data’s picture again', () => {
    const removal = removeAssetUses(typed(), PICTURE, BUILTIN_STYLES);
    if (!removal.ok) throw new Error(removal.reason);
    expect(removal.changed).toBe(true);
    expect(clipOf(removal.timeline, 'a')).not.toHaveProperty('player');
    expect(clipOf(removal.timeline, 'card')).not.toHaveProperty('player');
    // The clips stay where they were: it is the picture that goes, not the clip.
    expect(removal.timeline.video[0]!.clips.map((clip) => clip.id)).toEqual(['a', 'b']);
    expect(removeAssetUses(scenario(), PICTURE, BUILTIN_STYLES)).toMatchObject({
      ok: true,
      changed: false,
    });
    // They are listed as uses, though: the dialog tells which clips lose their picture.
    expect(assetUses(typed(), PICTURE, BUILTIN_STYLES)).toEqual({
      cards: [],
      clips: [],
      pictures: [
        { id: 'a', scene: null, type: 'playerInfo', fields: ['avatar'], rows: 0, badges: 0 },
        { id: 'card', scene: 'results', type: null, fields: ['avatar'], rows: 0, badges: 0 },
      ],
    });
  });

  it('keeps the other values of the clip and a picture that is another file', () => {
    const other = { asset: { ...FILE, sha256: 'c'.repeat(64) }, frame: OWN.frame };
    let tl = ok(typed(), { op: 'setPlayer', clips: ['b'], field: 'avatar', value: other }).timeline;
    tl = ok(tl, { op: 'setPlayer', clips: ['a'], field: 'name', value: 'Someone' }).timeline;
    const removal = removeAssetUses(tl, PICTURE, BUILTIN_STYLES);
    if (!removal.ok) throw new Error(removal.reason);
    expect(playerOf(removal.timeline, 'a')).toEqual({ name: 'Someone' });
    expect(playerOf(removal.timeline, 'b')).toEqual({ avatar: other });
  });
});

describe('the thumbnail’s own player values', () => {
  const design = () => ({
    ...newThumbnailDesign(),
    player: { avatar: OWN, country: 'FI' },
  });
  const FACTS: ThumbnailFacts = {
    values: { country: 'JP' },
    status: { rank: null, topPlay: null, misses: null, sliderBreaks: null },
  };

  it('is stored as an avatar and a country and nothing else', () => {
    expect(() => checkThumbnailDesign(design(), 'design')).not.toThrow();
    expect(() => checkThumbnailDesign({ ...design(), player: { name: 'x' } }, 'design')).toThrow();
    // An empty set is left out, as a clip's is.
    expect(() => checkThumbnailDesign({ ...design(), player: {} }, 'design')).toThrow();
  });

  it('is kept by a design that is mended, and leaves a design with none as it was', () => {
    expect(keptThumbnailDesign(design(), CLASSIC_THEME)?.design.player).toEqual({
      avatar: OWN,
      country: 'FI',
    });
    expect(keptThumbnailDesign(newThumbnailDesign(), CLASSIC_THEME)?.design).not.toHaveProperty(
      'player',
    );
  });

  it('is the country the thumbnail writes, none when it is null, the data’s when it has none', () => {
    expect(thumbnailData(FACTS, {}, undefined).values.country).toBe('JP');
    expect(thumbnailData(FACTS, {}, { country: 'FI' }).values.country).toBe('FI');
    expect(thumbnailData(FACTS, {}, { country: null }).values.country).toBe('');
    expect(thumbnailData(FACTS, {}, { avatar: OWN }).values.country).toBe('JP');
  });

  it('names its picture as a file of the project, a GIF too, and no layout preset keeps it', () => {
    expect(thumbnailAssetHashes(design()).has(PICTURE)).toBe(true);
    const gif = { asset: { ...FILE, type: 'gif' as const, name: 'me.gif' }, frame: OWN.frame };
    const animated = { ...design(), player: { avatar: gif } };
    expect(() => checkThumbnailDesign(animated, 'design')).not.toThrow();
    expect(thumbnailAssetHashes(animated).has(PICTURE)).toBe(true);
    expect(withoutPlayValues(design())).not.toHaveProperty('player');
  });
});

describe('fillPlayer', () => {
  const PLAIN = { asset: null, frame: { x: 0, y: 0, scale: 1 } };
  const FILLED: PlayerOverrides = {
    name: 'Invented Player',
    country: 'NO',
    globalRank: 12,
    avatar: OWN,
    cover: PLAIN,
    ownBadgesOnly: true,
    ownMonthlyOnly: true,
  };
  /** A player tag, a results card and a player card, which show different fields. */
  const cards = (): EditTimeline =>
    timeline({
      video: [
        videoTrack('tags', [
          element('a', 'playerInfo', 0, 4000),
          element('b', 'playerInfo', 4000, 4000),
        ]),
        videoTrack('counter', [element('pp', 'pp', 0, 8000)]),
        videoTrack('cards', [
          scene('card', 9000, 3000, { scene: 'results' }),
          scene('profile', 12_000, 3000, { scene: 'playerCard' }),
        ]),
      ],
    });

  it('writes to each clip the fields its style shows, and nothing to the rest', () => {
    const result = ok(cards(), {
      op: 'fillPlayer',
      clips: ['a', 'pp', 'card', 'profile'],
      player: FILLED,
    });
    expect(playerOf(result.timeline, 'a')).toEqual({
      name: 'Invented Player',
      country: 'NO',
      globalRank: 12,
      avatar: OWN,
    });
    expect(playerOf(result.timeline, 'card')).toEqual({
      name: 'Invented Player',
      globalRank: 12,
      avatar: OWN,
    });
    expect(playerOf(result.timeline, 'profile')).toEqual(FILLED);
    expect(playerOf(result.timeline, 'b')).toBeUndefined();
    expect(playerOf(result.timeline, 'pp')).toBeUndefined();
    expect(result.label).toBe('Player filled in on 3 clips');
  });

  it('replaces what was typed in a filled field, also where the player has no value, and keeps the place and the pp gain', () => {
    const typed = cards();
    (clipOf(typed, 'card') as SceneClip).player = { pp: 100, place: 3, ppGain: 12, name: 'Typed' };
    const result = ok(typed, { op: 'fillPlayer', clips: ['card'], player: FILLED });
    expect(playerOf(result.timeline, 'card')).toEqual({
      name: 'Invented Player',
      globalRank: 12,
      avatar: OWN,
      place: 3,
      ppGain: 12,
    });
  });

  it('gives each clip its own copy, which a change to another leaves alone', () => {
    const filled = ok(cards(), { op: 'fillPlayer', clips: ['a', 'b'], player: FILLED });
    const changed = ok(filled.timeline, {
      op: 'setPlayer',
      clips: ['a'],
      field: 'name',
      value: 'Another',
    });
    expect(playerOf(changed.timeline, 'b')!.name).toBe('Invented Player');
    expect(playerOf(filled.timeline, 'a')!.avatar).not.toBe(playerOf(filled.timeline, 'b')!.avatar);
  });

  it('copies the values to both halves of a split, each its own', () => {
    const filled = ok(cards(), { op: 'fillPlayer', clips: ['a'], player: FILLED });
    const split = ok(filled.timeline, { op: 'split', clips: ['a'], at: 2000, alone: true });
    const halves = split.timeline.video[0]!.clips.filter((clip) => clip.start < 4000);
    expect(halves).toHaveLength(2);
    for (const half of halves)
      expect((half as ElementClip).player).toEqual(playerOf(filled.timeline, 'a'));
    expect((halves[0] as ElementClip).player).not.toBe((halves[1] as ElementClip).player);
  });

  it('counts the filled picture as a use of its file', () => {
    const filled = ok(cards(), { op: 'fillPlayer', clips: ['a'], player: FILLED });
    expect(assetUses(filled.timeline, PICTURE).pictures.map((use) => use.id)).toEqual(['a']);
  });

  it('refuses when no clip named shows the player, and values no clip may store', () => {
    expect(refused(cards(), { op: 'fillPlayer', clips: ['pp'], player: FILLED })).toMatch(
      /shows no/,
    );
    expect(
      refused(cards(), { op: 'fillPlayer', clips: ['a'], player: { globalRank: 0 } }),
    ).toBeTruthy();
  });
});
