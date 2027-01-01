/**
 * Whether a card's style draws the play's place on the map: the four built-in results looks with
 * and without the best scores, as Auto and without the website's data; a style written in the
 * pack format with a text of the place, which a parameter may switch off; and the answers being
 * kept for the same inputs.
 */
import { describe, expect, it } from 'vitest';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { PlaceCheck } from '../src/style-packs/place-check.ts';
import type { PlaceCheckInput } from '../src/style-packs/place-check.ts';
import { themeColour } from '../src/style-packs/run/theme-values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { SceneTiming, StylePackManifest } from '../src/style-packs/types.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { AUTO, CHECKED_LOOKS, HORIZONTAL_CARDS, OFFLINE, ONLINE } from './card-fixtures.ts';
import { AUTO_TYPED, FAILED, FAILED_PLACED } from './card-pack-states.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type ScenePack = StylePackManifest & { readonly scene: SceneTiming };

const RESULTS = HORIZONTAL_CARDS.filter((manifest) => manifest.type === 'results') as ScenePack[];
const VERTICAL = CARD_MANIFESTS.filter(
  ({ type, orientation, plays }) =>
    type === 'results' && orientation === 'vertical' && plays === undefined,
) as ScenePack[];

/** The parameters of a pack with `options` over its defaults, as the renderer fills them in. */
function paramsOf(
  manifest: StylePackManifest,
  options: Record<string, boolean | string>,
): Map<string, Value> {
  const params = new Map<string, Value>();
  for (const param of manifest.params ?? []) {
    const given = options[param.key] ?? param.default;
    params.set(
      param.key,
      param.kind === 'colour' ? themeColour(CLASSIC_THEME.accent) : (given as Value),
    );
  }
  return params;
}

function inputOf(
  pack: ScenePack,
  data: SceneData,
  options: Record<string, boolean | string> = {},
  own: PlaceCheckInput['own'] = {},
): PlaceCheckInput {
  return {
    pack: { key: pack.id, manifest: pack },
    params: paramsOf(pack, options),
    theme: CLASSIC_THEME,
    data,
    own,
  };
}

/** A results style of the pack format: the place as a text, shown while its `place` option is on. */
function placeStyle(showWhen: string | null, text = '{online.leaderboardRank.text}'): ScenePack {
  const result = validateStylePack(
    {
      ...minimalPack(),
      id: 'test:results.place',
      type: 'results',
      name: 'Place',
      box: { width: 1920, height: 1080, resize: 'scale' },
      place: { x: 0, y: 0 },
      scene: { natural: 4000, settle: 1000 },
      params: [{ key: 'place', kind: 'boolean', label: 'Place', default: true }],
      root: [
        { type: 'text', id: 'title', text: '{beatmap.title}', x: 100, y: 100, size: 40 },
        {
          type: 'text',
          id: 'place',
          text,
          x: 100,
          y: 200,
          size: 40,
          ...(showWhen === null ? {} : { visible: showWhen }),
        },
      ],
    },
    ['style.json'],
  );
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
  return result.pack.manifest as ScenePack;
}

describe('whether a card draws the place', () => {
  it('says no for every built-in results look when the best scores are off', () => {
    const check = new PlaceCheck();
    expect(RESULTS).toHaveLength(CHECKED_LOOKS.length);
    for (const pack of RESULTS) {
      expect(check.drawsPlace(inputOf(pack, ONLINE, { topPlays: false })), pack.id).toBe(false);
    }
  });

  it('says yes for every built-in look when they are on and the website gave the best scores', () => {
    const check = new PlaceCheck();
    for (const pack of RESULTS) {
      expect(check.drawsPlace(inputOf(pack, ONLINE, { topPlays: true })), pack.id).toBe(true);
    }
  });

  it('says no for Auto, without the website’s data and without any best score', () => {
    const check = new PlaceCheck();
    const noBestScores: SceneData = {
      ...ONLINE,
      online: { ...ONLINE.online!, topPlays: [], topPlayIndex: null },
    };
    for (const pack of RESULTS) {
      expect(check.drawsPlace(inputOf(pack, AUTO)), `${pack.id} Auto`).toBe(false);
      expect(check.drawsPlace(inputOf(pack, OFFLINE)), `${pack.id} offline`).toBe(false);
      expect(check.drawsPlace(inputOf(pack, noBestScores)), `${pack.id} no scores`).toBe(false);
    }
  });

  it('says no for Auto with best scores typed for the card, whether or not a place is typed', () => {
    const check = new PlaceCheck();
    const own = { topPlays: AUTO_TYPED.topPlays! };
    for (const pack of RESULTS) {
      expect(check.drawsPlace(inputOf(pack, AUTO, { topPlays: true }, own)), pack.id).toBe(false);
      expect(
        check.drawsPlace(inputOf(pack, AUTO, { topPlays: true }, { ...own, player: { place: 7 } })),
        `${pack.id}, a typed place`,
      ).toBe(false);
    }
  });

  it('is not changed by a place typed for the card', () => {
    const check = new PlaceCheck();
    for (const pack of RESULTS) {
      expect(
        check.drawsPlace(inputOf(pack, AUTO, { topPlays: true }, { player: { place: 7 } })),
        pack.id,
      ).toBe(false);
      expect(
        check.drawsPlace(inputOf(pack, ONLINE, { topPlays: true }, { player: { place: null } })),
        pack.id,
      ).toBe(true);
    }
  });

  it('says yes for a failed play whose card lists the best scores (the failure is the page’s to say)', () => {
    const check = new PlaceCheck();
    for (const pack of RESULTS) {
      expect(check.drawsPlace(inputOf(pack, FAILED, { topPlays: true })), pack.id).toBe(true);
      expect(check.drawsPlace(inputOf(pack, FAILED_PLACED, { topPlays: true })), pack.id).toBe(
        true,
      );
    }
  });

  it('says yes for the vertical card, which has it with the player, except for Auto', () => {
    const check = new PlaceCheck();
    for (const pack of VERTICAL) {
      expect(check.drawsPlace(inputOf(pack, ONLINE)), pack.id).toBe(true);
      // The place can come from the scores on this computer.
      expect(check.drawsPlace(inputOf(pack, OFFLINE)), pack.id).toBe(true);
      expect(check.drawsPlace(inputOf(pack, AUTO)), pack.id).toBe(false);
    }
  });

  it('says yes for a style that writes the place as a text', () => {
    const check = new PlaceCheck();
    expect(check.drawsPlace(inputOf(placeStyle(null), ONLINE))).toBe(true);
  });

  it('says no for that style when a parameter turns the text off, and yes when it is on again', () => {
    const check = new PlaceCheck();
    const style = placeStyle('var(--place)');
    expect(check.drawsPlace(inputOf(style, ONLINE, { place: false }))).toBe(false);
    expect(check.drawsPlace(inputOf(style, ONLINE, { place: true }))).toBe(true);
  });

  it('says no for a style whose text does not read the place', () => {
    const check = new PlaceCheck();
    expect(check.drawsPlace(inputOf(placeStyle(null, '{beatmap.title}'), ONLINE))).toBe(false);
  });

  it('is not changed by a filter of the board: the place is worked out as an unfiltered one', () => {
    const check = new PlaceCheck();
    const filtered: SceneData = {
      ...ONLINE,
      online: { ...ONLINE.online!, leaderboardFilter: 'HDDT', leaderboardRank: null },
    };
    for (const pack of RESULTS) {
      expect(check.drawsPlace(inputOf(pack, filtered, { topPlays: true })), pack.id).toBe(true);
    }
  });

  it('works an answer out once for the same style, parameters, theme and data', () => {
    const check = new PlaceCheck();
    const pack = RESULTS[0]!;
    check.drawsPlace(inputOf(pack, ONLINE, { topPlays: true }));
    expect(check.evaluations).toBe(1);
    // The same inputs, made again: nothing is worked out.
    check.drawsPlace(inputOf(pack, ONLINE, { topPlays: true }));
    expect(check.evaluations).toBe(1);
    // Any one of them changed is another answer.
    check.drawsPlace(inputOf(pack, ONLINE, { topPlays: false }));
    expect(check.evaluations).toBe(2);
    check.drawsPlace(inputOf(pack, OFFLINE, { topPlays: true }));
    expect(check.evaluations).toBe(3);
    check.drawsPlace(inputOf(pack, ONLINE, { topPlays: true }, { player: { name: 'Typed' } }));
    expect(check.evaluations).toBe(4);
    check.drawsPlace({
      ...inputOf(pack, ONLINE, { topPlays: true }),
      theme: { ...CLASSIC_THEME, accent: '#123456' },
    });
    expect(check.evaluations).toBe(5);
  });

  it('does not work an answer out again for a place typed for the card, which is replaced anyway', () => {
    const check = new PlaceCheck();
    const pack = RESULTS[0]!;
    check.drawsPlace(inputOf(pack, ONLINE, {}, { player: { name: 'Typed' } }));
    check.drawsPlace(inputOf(pack, ONLINE, {}, { player: { name: 'Typed', place: 7 } }));
    check.drawsPlace(inputOf(pack, ONLINE, {}, { player: { name: 'Typed', place: null } }));
    expect(check.evaluations).toBe(1);
  });

  it('is judged with the beatmap values of the card, each set by itself', () => {
    const check = new PlaceCheck();
    const pack = placeStyle('beatmap.favourites == 5');
    const drawn = (favourites: number): boolean =>
      check.drawsPlace(inputOf(pack, ONLINE, {}, { beatmap: { favourites } }));
    expect(drawn(4)).toBe(false);
    expect(drawn(5)).toBe(true);
    expect(drawn(4)).toBe(false);
    expect(check.evaluations).toBe(2);
  });

  it('keeps a bounded number of answers', () => {
    const check = new PlaceCheck();
    const pack = RESULTS[0]!;
    for (let name = 0; name < 200; name++) {
      check.drawsPlace(inputOf(pack, ONLINE, {}, { player: { name: `Name ${name}` } }));
    }
    expect(check.evaluations).toBe(200);
    // The oldest are gone: asked again, they are worked out again.
    check.drawsPlace(inputOf(pack, ONLINE, {}, { player: { name: 'Name 0' } }));
    expect(check.evaluations).toBe(201);
    // The newest are still there.
    check.drawsPlace(inputOf(pack, ONLINE, {}, { player: { name: 'Name 199' } }));
    expect(check.evaluations).toBe(201);
  });
});

describe('whether an installed style that gates the place by time or by value draws it', () => {
  /** A results style whose text (the place by default) has the `visible` expression `showWhen`; `scene` is its timing. */
  function gated(
    showWhen: string,
    scene: SceneTiming = { natural: 4000, settle: 0 },
    text = '{online.leaderboardRank.text}',
  ): ScenePack {
    const result = validateStylePack(
      {
        ...minimalPack(),
        id: 'test:results.gated',
        type: 'results',
        name: 'Gated',
        box: { width: 1920, height: 1080, resize: 'scale' },
        place: { x: 0, y: 0 },
        scene,
        root: [
          { type: 'text', id: 'title', text: '{beatmap.title}', x: 100, y: 100, size: 40 },
          {
            type: 'text',
            id: 'place',
            text,
            x: 100,
            y: 200,
            size: 40,
            visible: showWhen,
          },
        ],
      },
      ['style.json'],
    );
    if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
    return result.pack.manifest as ScenePack;
  }

  it('says yes for a place shown only late in the card, whatever its settle time says', () => {
    const check = new PlaceCheck();
    expect(check.drawsPlace(inputOf(gated('scene.time > 3000'), ONLINE))).toBe(true);
  });

  it('says no for a place that is never shown, late or not', () => {
    const check = new PlaceCheck();
    expect(check.drawsPlace(inputOf(gated('scene.time > 99999'), ONLINE))).toBe(false);
  });

  it('says yes for a badge drawn only for the first three places', () => {
    const check = new PlaceCheck();
    expect(
      check.drawsPlace(inputOf(gated('online.leaderboardRank <= 3', undefined, 'TOP 3'), ONLINE)),
    ).toBe(true);
  });

  it('says yes for a place shown only above 100', () => {
    const check = new PlaceCheck();
    expect(check.drawsPlace(inputOf(gated('online.leaderboardRank > 100'), ONLINE))).toBe(true);
  });
});
