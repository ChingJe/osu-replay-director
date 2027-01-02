/**
 * The website's beatmap values a card shows in place of the data's: which cards have them, what is
 * accepted, how they are drawn with and without the website, and that each card's are its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cardLookKey } from '../src/edit/card-look.ts';
import { lookKey } from '../src/edit/clip-look.ts';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { applyLayoutPresetScenes } from '../src/edit/preset-scenes-apply.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { cardLooksOf } from '../src/edit/card-look.ts';
import { firstProblem } from '../src/field-checks.ts';
import { cardChangesOf, sceneDataForCard } from '../src/scenes/player-values.ts';
import { sceneText } from '../src/scenes/scene-data.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { beatmapFieldsOf } from '../src/scenes/stored-options.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { packBeatmapFields } from '../src/style-packs/beatmap-reads.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import { builtinSceneLooks } from '../src/style-packs/scene-styles.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import {
  BEATMAP_FIELDS,
  BEATMAP_STATUSES,
  checkBeatmapOverrides,
} from '../src/styles/beatmap-overrides.ts';
import type { BeatmapField, BeatmapOverrides } from '../src/styles/beatmap-overrides.ts';
import { ELEMENT_TYPES, THUMBNAIL_TYPE } from '../src/styles/element-types.ts';
import type { StyledType } from '../src/styles/element-types.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import { AUTO, CHECKED_LOOKS, OFFLINE, ONLINE, byId, cardFrame, placed } from './card-fixtures.ts';
import { clipOf, ok, problemOf, refused } from './edit-ops-fixtures.ts';
import { element, scene, timeline, videoTrack } from './edit-fixtures.ts';

const TYPED: BeatmapOverrides = {
  status: 'loved',
  favourites: 1234,
  playCount: 56_789,
  rankedDate: '2019-03-05',
};

const TYPES: readonly StyledType[] = [...ELEMENT_TYPES, ...SCENE_KINDS, THUMBNAIL_TYPE];

function scenario(): EditTimeline {
  return timeline({
    video: [
      videoTrack('cards', [
        scene('one', 0, 3000, { scene: 'beatmapCard' }),
        scene('two', 4000, 3000, { scene: 'beatmapCard' }),
        scene('end', 8000, 3000, { scene: 'results' }),
      ]),
    ],
  });
}

const card = (from: EditTimeline, id: string): SceneClip => clipOf(from, id) as SceneClip;

const typedOn = (from: EditTimeline, clips: string[]): EditTimeline =>
  BEATMAP_FIELDS.reduce(
    (now, field) => ok(now, { op: 'setBeatmap', clips, field, value: TYPED[field] }).timeline,
    from,
  );

describe('the cards with beatmap values', () => {
  it('are the horizontal beatmap cards of one play among the built-in styles', () => {
    for (const { id, type, orientation, plays } of TYPES.flatMap((kind) =>
      BUILTIN_STYLES.stylesOf(kind),
    )) {
      const offers = type === 'beatmapCard' && orientation === undefined && plays === undefined;
      expect(
        beatmapFieldsOf(BUILTIN_STYLES, { shape: 'horizontal', type, styleId: id, options: {} }),
        id,
      ).toEqual(offers ? BEATMAP_FIELDS : []);
    }
  });

  it('have the fields a style of a pack shows, and none that it only asks after', () => {
    const manifest = (root: object): StylePackManifest =>
      ({ id: 'test:results.mine', type: 'results', name: 'Mine', version: '1', root }) as never;
    const reads = (text: string): BeatmapField[] => packBeatmapFields(manifest({ text }));
    expect(reads('{beatmap.favourites}')).toEqual(['favourites']);
    expect(reads('{beatmap.rankedDate.text} {beatmap.status.text}')).toEqual([
      'status',
      'rankedDate',
    ]);
    expect(reads("{beatmap.status.text == 'Loved' ? 1 : 0}")).toEqual(['status']);
    expect(reads('beatmap.status.text == null and beatmap.playCount != null')).toEqual([]);
    expect(reads('mybeatmap.status beatmap.statusOf x.beatmap.status')).toEqual([]);
    const own = packStyleDefinition(manifest({ text: '{beatmap.favourites.text}' }), [], 'a');
    const styles = registryWithPacks(BUILTIN_STYLES, [own]);
    expect(
      beatmapFieldsOf(styles, {
        shape: 'horizontal',
        type: 'results',
        styleId: own.id,
        options: {},
      }),
    ).toEqual(['favourites']);
  });
});

describe('what may be stored', () => {
  const problem = (value: unknown): string | null =>
    firstProblem(() => checkBeatmapOverrides(value, 'beatmap'));

  it('is any of the values, up to its limits', () => {
    for (const value of [
      TYPED,
      { favourites: 0 },
      { playCount: 999_999_999 },
      { rankedDate: '2007-01-01' },
      { rankedDate: '2099-12-31' },
      { rankedDate: '2024-02-29' },
    ]) {
      expect(problem(value), JSON.stringify(value)).toBeNull();
    }
  });

  it.each([
    [{}],
    [{ passRate: 1 }],
    [{ status: 'Ranked' }],
    [{ status: null }],
    [{ favourites: -1 }],
    [{ favourites: 1.5 }],
    [{ favourites: '12' }],
    [{ playCount: 1_000_000_000 }],
    [{ rankedDate: '2023-02-29' }],
    [{ rankedDate: '2023-13-01' }],
    [{ rankedDate: '2023-1-1' }],
    [{ rankedDate: '2006-12-31' }],
    [{ rankedDate: '2100-01-01' }],
    [{ rankedDate: 1_700_000_000_000 }],
  ])('is nothing else: %j', (value) => {
    expect(problem(value)).toMatch(/^beatmap/);
    const wrong = scenario();
    card(wrong, 'one').beatmap = value as BeatmapOverrides;
    expect(problemOf(wrong)).toMatch(/beatmap/);
  });
});

describe('setBeatmap and resetBeatmap', () => {
  it('change the card named and no other, in one step each', () => {
    const typed = ok(scenario(), {
      op: 'setBeatmap',
      clips: ['one'],
      field: 'favourites',
      value: 12,
    });
    expect(typed.label).toBe('Beatmap values of Beatmap card');
    expect(card(typed.timeline, 'one').beatmap).toEqual({ favourites: 12 });
    expect(card(typed.timeline, 'two')).toEqual(card(scenario(), 'two'));
    expect(problemOf(typed.timeline)).toBeNull();
  });

  it('write to the selected cards that show the field', () => {
    const { timeline: both } = ok(scenario(), {
      op: 'setBeatmap',
      clips: ['one', 'two', 'end'],
      field: 'status',
      value: 'loved',
    });
    expect(card(both, 'one').beatmap).toEqual({ status: 'loved' });
    expect(card(both, 'two').beatmap).toEqual({ status: 'loved' });
    expect(card(both, 'end')).not.toHaveProperty('beatmap');
  });

  it('refuse a value out of range and a card that shows none', () => {
    expect(
      refused(scenario(), { op: 'setBeatmap', clips: ['one'], field: 'playCount', value: -1 }),
    ).toMatch(/Not a valid value/);
    expect(
      refused(scenario(), { op: 'setBeatmap', clips: ['end'], field: 'status', value: 'loved' }),
    ).toBe('Results does not show a status');
  });

  it('give a field back to the data, and leave no key when none is left', () => {
    const typed = typedOn(scenario(), ['one', 'two']);
    const some = ok(typed, { op: 'resetBeatmap', clips: ['one'], fields: ['status'] }).timeline;
    const { status: _, ...rest } = TYPED;
    expect(card(some, 'one').beatmap).toEqual(rest);
    expect(card(some, 'two').beatmap).toEqual(TYPED);
    const none = ok(typed, { op: 'resetBeatmap', clips: ['one'], fields: [...BEATMAP_FIELDS] });
    expect(card(none.timeline, 'one')).toEqual(card(scenario(), 'one'));
    expect(refused(scenario(), { op: 'resetBeatmap', clips: ['one'], fields: ['status'] })).toMatch(
      /no beatmap value of its own/,
    );
  });

  it('are kept by both halves of a split card, each its own', () => {
    const halves = ok(typedOn(scenario(), ['one']), {
      op: 'split',
      clips: ['one'],
      at: 1500,
      alone: false,
    }).timeline;
    const [first, second] = halves.video[0]!.clips as SceneClip[];
    expect(second!.beatmap).toEqual(TYPED);
    const changed = ok(halves, {
      op: 'setBeatmap',
      clips: [first!.id],
      field: 'favourites',
      value: 1,
    }).timeline;
    expect(card(changed, first!.id).beatmap!.favourites).toBe(1);
    expect(card(changed, second!.id).beatmap).toEqual(TYPED);
  });
});

describe('a layout preset', () => {
  it('does not keep the values', () => {
    const typed = typedOn(scenario(), ['one']);
    const saved = (from: EditTimeline): string =>
      JSON.stringify([layoutPresetTracksOf(from, 20), cardLooksOf(from, builtinSceneLooks())]);
    expect(saved(typed)).toBe(saved(scenario()));
    const hud = (beatmap?: BeatmapOverrides): EditTimeline =>
      timeline({
        video: [
          videoTrack('hud', [
            { ...element('pp', 'pp', 0, 8000), ...(beatmap === undefined ? {} : { beatmap }) },
          ]),
        ],
      });
    expect(problemOf(hud(TYPED))).toBeNull();
    expect(saved(hud(TYPED))).toBe(saved(hud()));
  });

  it('leaves them on the card when it is applied', () => {
    const typed = typedOn(scenario(), ['one']);
    const looks = builtinSceneLooks();
    const block = { ...looks.beatmapCard[0]!, styleId: 'builtin:beatmapCard.block' };
    const applied = applyLayoutPresetScenes(typed, { ...looks, beatmapCard: [block] }, () => ({
      dim: 0,
      blur: 0,
      colour: null,
    }));
    expect(card(applied, 'one').styleId).toBe('builtin:beatmapCard.block');
    expect(card(applied, 'one').beatmap).toEqual(TYPED);
  });
});

describe('the look of a card', () => {
  it('is another one with values, whichever they are', () => {
    const [one, two] = scenario().video[0]!.clips as SceneClip[];
    expect(cardLookKey(one!)).toBe(cardLookKey(two!));
    expect(cardLookKey({ ...one!, beatmap: { favourites: 1 } })).not.toBe(cardLookKey(two!));
    // Both kinds of values have a play count.
    const look = { ...one!, type: 'beatmapCard' as const };
    expect(lookKey({ ...look, beatmap: { playCount: 5 } })).not.toBe(
      lookKey({ ...look, player: { playCount: 5 } }),
    );
  });
});

describe('a beatmap card', () => {
  const settled = (look: (typeof CHECKED_LOOKS)[number], data: SceneData) => {
    const manifest = CARD_MANIFESTS.find(
      ({ id }) => id === `builtin:beatmapCard.${look.tokens.id}`,
    )!;
    return cardFrame(manifest, data, {}, manifest.scene!.settle!, look.theme);
  };
  const textOf = (frame: ReturnType<typeof settled>, id: string): string | undefined => {
    const node = byId(frame, id)?.node;
    return node?.type === 'text' ? node.text.toLowerCase() : undefined;
  };

  it.each(CHECKED_LOOKS)('draws the typed values without the website in $tokens.id', (look) => {
    for (const data of [OFFLINE, AUTO, ONLINE]) {
      const frame = settled(look, sceneDataForCard(data, { beatmap: TYPED }));
      expect(textOf(frame, 'ranked-text')).toBe('loved 2019-03-05');
      const written = placed(frame).flatMap(({ node }) =>
        node.type === 'text' ? [node.text.toLowerCase()] : [],
      );
      expect(written).toContain('56,789');
      expect(written.some((text) => text.includes('1,234'))).toBe(true);
    }
    expect(textOf(settled(look, OFFLINE), 'ranked-text')).toBeUndefined();
  });

  it('follows the website for what is not typed, and does not change its data', () => {
    const before = JSON.stringify(ONLINE);
    const data = sceneDataForCard(ONLINE, { beatmap: { favourites: 7 } });
    expect(sceneText(data, 'beatmap.favourites')).toBe('7');
    expect(sceneText(data, 'beatmap.status')).toBe(sceneText(ONLINE, 'beatmap.status'));
    expect(sceneText(data, 'beatmap.playCount')).toBe(sceneText(ONLINE, 'beatmap.playCount'));
    expect(sceneValues(data).get('beatmap.favourites')).toBe(7);
    expect(JSON.stringify(ONLINE)).toBe(before);
  });

  it('shows a typed 0 over the website’s number, as text and as the number a style reads', () => {
    expect(sceneText(ONLINE, 'beatmap.favourites')).not.toBe('0');
    expect(sceneText(ONLINE, 'beatmap.playCount')).not.toBe('0');
    const none = sceneDataForCard(ONLINE, { beatmap: { favourites: 0, playCount: 0 } });
    const some = sceneDataForCard(ONLINE, { beatmap: { favourites: 7, playCount: 8 } });
    expect(sceneText(none, 'beatmap.favourites')).toBe('0');
    expect(sceneText(none, 'beatmap.playCount')).toBe('0');
    expect(sceneValues(none).get('beatmap.favourites')).toBe(0);
    expect(sceneValues(none).get('beatmap.playCount')).toBe(0);
    expect(sceneValues(some).get('beatmap.playCount')).toBe(8);
    expect(sceneValues(ONLINE).get('beatmap.playCount')).toBe(ONLINE.beatmap.online!.playCount);
  });

  it.each(CHECKED_LOOKS)(
    'writes a typed status with no date of the website in $tokens.id',
    (look) => {
      const typed = sceneDataForCard(ONLINE, { beatmap: { status: 'graveyard' } });
      const frame = settled(look, typed);
      expect(textOf(frame, 'ranked-text')).toBe('graveyard');
      const day = sceneText(ONLINE, 'beatmap.rankedDate')!;
      const written = (from: typeof frame): boolean =>
        placed(from).some(({ node }) => node.type === 'text' && node.text.includes(day));
      expect(written(frame)).toBe(false);
      expect(written(settled(look, ONLINE))).toBe(true);
    },
  );

  it('does not make a profile of them', () => {
    const typed = sceneValues(sceneDataForCard(OFFLINE, { beatmap: TYPED }));
    expect(typed.get('scene.online')).toBe(false);
    expect(typed.get('beatmap.passRate')).toBeNull();
  });

  it('is drawn from everything the clip changed', () => {
    const clip = card(typedOn(scenario(), ['one']), 'one');
    expect(cardChangesOf({ ...clip, player: { name: 'x' } })).toEqual({
      player: { name: 'x' },
      beatmap: TYPED,
      topPlays: undefined,
    });
  });
});

describe('the date of a status', () => {
  const WEBSITE_DAY = sceneText(ONLINE, 'beatmap.rankedDate')!;
  const OWN_DAY = '2019-03-05';
  const UNDATED: readonly unknown[] = ['pending', 'wip', 'graveyard'];
  const rows = [undefined, ...BEATMAP_STATUSES].flatMap((status) =>
    [undefined, OWN_DAY].flatMap((rankedDate) =>
      [true, false].map((website) => {
        const fromWebsite = website && !UNDATED.includes(status) ? WEBSITE_DAY : null;
        return { status, rankedDate, website, shown: rankedDate ?? fromWebsite };
      }),
    ),
  );

  it.each(rows)(
    'typed $status and $rankedDate, a date of the website $website: $shown',
    ({ status, rankedDate, website, shown }) => {
      const beatmap: BeatmapOverrides = {
        ...(status === undefined ? {} : { status }),
        ...(rankedDate === undefined ? {} : { rankedDate }),
      };
      const online = { ...ONLINE.beatmap.online! };
      if (!website) online.rankedDate = null;
      const base = { ...ONLINE, beatmap: { ...ONLINE.beatmap, online } };
      const data = sceneDataForCard(base, { beatmap });
      expect(sceneText(data, 'beatmap.rankedDate')).toBe(shown);
      expect(sceneValues(data).get('beatmap.rankedDate.text')).toBe(shown);
    },
  );

  it('is the website’s for a status of the website’s, whichever it is', () => {
    for (const status of BEATMAP_STATUSES) {
      const online = { ...ONLINE.beatmap.online!, status };
      const data = { ...ONLINE, beatmap: { ...ONLINE.beatmap, online } };
      expect(sceneText(data, 'beatmap.rankedDate'), status).toBe(WEBSITE_DAY);
    }
  });
});

describe.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago'])('in the time zone %s', (zone) => {
  beforeEach(() => vi.stubEnv('TZ', zone));
  afterEach(() => vi.unstubAllEnvs());

  it('accepts and writes the date that was typed', () => {
    expect(firstProblem(() => checkBeatmapOverrides({ rankedDate: '2099-12-31' }, 'b'))).toBeNull();
    const data = sceneDataForCard(OFFLINE, { beatmap: { rankedDate: '2099-12-31' } });
    expect(sceneText(data, 'beatmap.rankedDate')).toBe('2099-12-31');
  });
});
