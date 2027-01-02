/**
 * When the inspector greys out the Data section and the Place row of a card: the card's look
 * draws no place on the map (the best scores off, Auto, no website data), the play failed, a
 * selection of several clips, and what the clips keep while their settings are off. Each clip is
 * judged from its own look, options and values only.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  BOARD_DATA_KEYS,
  BUILTIN_STYLES,
  SAMPLE_SCENE_DATA,
  sceneDataForCard,
  sceneValues,
  validateStylePack,
} from '@ord/core';
import type { SceneData } from '@ord/core';
import type { EditContext, EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { drawsPlace } from '../src/scenes/card-places.ts';
import { dataOffTip, fieldsToReset, placeOffTip } from '../src/studio/panel/place-use.ts';
import { clipsOf, contextFor, pairOf, run } from './clip-independence-pairs.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { LOOK_IDS } from '../../core/src/theme/looks.ts';

const ONLINE: SceneData = SAMPLE_SCENE_DATA;
const AUTO: SceneData = { ...ONLINE, play: { ...ONLINE.play, auto: true } };
const OFFLINE: SceneData = {
  ...ONLINE,
  player: { ...ONLINE.player, online: null },
  beatmap: { ...ONLINE.beatmap, online: null },
  online: null,
};
const NO_BEST_SCORES: SceneData = {
  ...ONLINE,
  online: { ...ONLINE.online!, topPlays: [], topPlayIndex: null },
};
const FAILED: SceneData = {
  ...ONLINE,
  play: { ...ONLINE.play, grade: 'F', pp: null, failed: { atMs: 58_000, fraction: 0.45 } },
  online: { ...ONLINE.online!, topPlayIndex: null },
};

/** The tips as the user reads them: written out here, apart from the source's. */
const NO_PLACE_TIP =
  'This clip’s look draws no place on the map, so these settings change nothing. They stay with the clip for when it does.';
const FAILED_TIP = 'A failed play has no place on the map.';

const CTX: EditContext = contextFor(BUILTIN_STYLES, FACTS);

/** The results card of the new time line, drawn in `look`, and the time line. */
function results(look: (typeof LOOK_IDS)[number] = 'arc'): {
  timeline: EditTimeline;
  card: SceneClip;
} {
  const base = newTimeline();
  const id = clipsOf(base).find((clip) => clip.kind === 'scene' && clip.scene === 'results')!.id;
  const timeline = run(
    base,
    { op: 'setLook', clips: [id], styleId: `builtin:results.${look}` },
    CTX,
  );
  return { timeline, card: cardOf(timeline, id) };
}

function cardOf(timeline: EditTimeline, id: string): SceneClip {
  return clipsOf(timeline).find((clip) => clip.id === id) as SceneClip;
}

/** `timeline` with option `key` of clip `id` set. */
function withOption(timeline: EditTimeline, id: string, key: string, value: boolean | string) {
  return run(timeline, { op: 'setLook', clips: [id], option: { key, value } }, CTX);
}

/** The Data keys a clip stores, as they are stored. */
function dataKeysOf(clip: SceneClip): Record<string, unknown> {
  return Object.fromEntries(
    BOARD_DATA_KEYS.filter((key) => Object.hasOwn(clip.options, key)).map((key) => [
      key,
      clip.options[key],
    ]),
  );
}

describe('the Data section of a results card', () => {
  it.each(LOOK_IDS)(
    'is off in %s when the best scores are off, and on when they are on',
    (look) => {
      const { timeline, card } = results(look);
      expect(dataOffTip([card], ONLINE, 'horizontal')).toBeNull();
      const off = cardOf(withOption(timeline, card.id, 'topPlays', false), card.id);
      expect(dataOffTip([off], ONLINE, 'horizontal')).toBe(NO_PLACE_TIP);
    },
  );

  it('is off for Auto, without the website’s data and without any best score', () => {
    const { card } = results();
    expect(dataOffTip([card], AUTO, 'horizontal')).toBe(NO_PLACE_TIP);
    expect(dataOffTip([card], OFFLINE, 'horizontal')).toBe(NO_PLACE_TIP);
    expect(dataOffTip([card], NO_BEST_SCORES, 'horizontal')).toBe(NO_PLACE_TIP);
  });

  it('is on while the play’s data is not there to tell', () => {
    const { card } = results();
    expect(dataOffTip([card], null, 'horizontal')).toBeNull();
    expect(placeOffTip([card], null, 'horizontal')).toBeNull();
  });

  it('comes back with the values it had, and turning the best scores off and on edits no Data key', () => {
    const base = results().timeline;
    const id = cardOf(base, results().card.id).id;
    let timeline = withOption(base, id, 'order', 'score');
    timeline = withOption(timeline, id, 'boardSize', '50');
    const before = dataKeysOf(cardOf(timeline, id));
    expect(Object.keys(before).length).toBeGreaterThanOrEqual(2);
    const off = withOption(timeline, id, 'topPlays', false);
    expect(dataOffTip([cardOf(off, id)], ONLINE, 'horizontal')).toBe(NO_PLACE_TIP);
    expect(dataKeysOf(cardOf(off, id))).toEqual(before);
    const on = withOption(off, id, 'topPlays', true);
    expect(dataOffTip([cardOf(on, id)], ONLINE, 'horizontal')).toBeNull();
    expect(dataKeysOf(cardOf(on, id))).toEqual(before);
  });

  it('is judged for each card alone: one card off leaves the other’s Data on and untouched', () => {
    const pair = pairOf(newTimeline(), CTX, 'scene:results', null);
    const a = pair.a as SceneClip;
    const b = pair.b as SceneClip;
    const timeline = withOption(pair.timeline, a.id, 'topPlays', false);
    expect(dataOffTip([cardOf(timeline, a.id)], ONLINE, 'horizontal')).toBe(NO_PLACE_TIP);
    expect(dataOffTip([cardOf(timeline, b.id)], ONLINE, 'horizontal')).toBeNull();
    // Editing B's Data changes nothing stored on A.
    const aBefore = JSON.stringify(cardOf(timeline, a.id));
    const edited = withOption(timeline, b.id, 'order', 'score');
    expect(JSON.stringify(cardOf(edited, a.id))).toBe(aBefore);
    expect(dataOffTip([cardOf(edited, a.id)], ONLINE, 'horizontal')).toBe(NO_PLACE_TIP);
  });

  it('is off only when every card selected draws no place; an edit reaches them all', () => {
    const pair = pairOf(newTimeline(), CTX, 'scene:results', null);
    const a = pair.a as SceneClip;
    const b = pair.b as SceneClip;
    const oneOff = withOption(pair.timeline, a.id, 'topPlays', false);
    const both = [cardOf(oneOff, a.id), cardOf(oneOff, b.id)];
    expect(dataOffTip(both, ONLINE, 'horizontal')).toBeNull();
    // The edit the section makes (one `setLook` for each selected card) is written to both.
    const written = run(
      oneOff,
      {
        op: 'setLook',
        clips: [a.id, b.id],
        option: { key: 'order', value: 'score' },
      },
      CTX,
    );
    expect(cardOf(written, a.id).options.order).toBe('score');
    expect(cardOf(written, b.id).options.order).toBe('score');
    const bothOff = withOption(oneOff, b.id, 'topPlays', false);
    expect(dataOffTip([cardOf(bothOff, a.id), cardOf(bothOff, b.id)], ONLINE, 'horizontal')).toBe(
      NO_PLACE_TIP,
    );
  });

  it('is on when a leaderboard is selected with a results card that draws no place', () => {
    const { timeline, card } = results();
    const off = cardOf(withOption(timeline, card.id, 'topPlays', false), card.id);
    const board = clipsOf(timeline).find(
      (clip): clip is ElementClip => clip.kind === 'element' && clip.type === 'leaderboard',
    )!;
    expect(dataOffTip([off, board], ONLINE, 'horizontal')).toBeNull();
    expect(dataOffTip([off], ONLINE, 'horizontal')).toBe(NO_PLACE_TIP);
  });

  it('is off for a failed play whose card lists the best scores, with its own tip', () => {
    const { timeline, card } = results();
    expect(dataOffTip([card], FAILED, 'horizontal')).toBe(FAILED_TIP);
    // A failed play is no place on the map for a card that draws none either: the look says so.
    const off = cardOf(withOption(timeline, card.id, 'topPlays', false), card.id);
    expect(dataOffTip([off], FAILED, 'horizontal')).toBe(NO_PLACE_TIP);
  });
});

describe('the Place row of a results card', () => {
  it('is off while the card draws no place, keeps what was typed, and draws it when the place comes back', () => {
    const { timeline, card } = results();
    const typed = run(
      withOption(timeline, card.id, 'topPlays', false),
      { op: 'setPlayer', clips: [card.id], field: 'place', value: 7 },
      CTX,
    );
    const off = cardOf(typed, card.id);
    expect(placeOffTip([off], ONLINE, 'horizontal')).toBe(NO_PLACE_TIP);
    expect(off.player?.place).toBe(7);
    const on = cardOf(withOption(typed, card.id, 'topPlays', true), card.id);
    expect(placeOffTip([on], ONLINE, 'horizontal')).toBeNull();
    expect(on.player?.place).toBe(7);
    expect(
      sceneValues(sceneDataForCard(ONLINE, { player: on.player })).get('online.leaderboardRank'),
    ).toBe(7);
  });

  it('is off for Auto and without the website’s data, and on for a failed play that lists the scores', () => {
    const { card } = results();
    expect(placeOffTip([card], AUTO, 'horizontal')).toBe(NO_PLACE_TIP);
    expect(placeOffTip([card], OFFLINE, 'horizontal')).toBe(NO_PLACE_TIP);
    expect(placeOffTip([card], FAILED, 'horizontal')).toBeNull();
  });

  it('is judged for each card alone, and a selection is off only when none of them draws a place', () => {
    const pair = pairOf(newTimeline(), CTX, 'scene:results', null);
    const a = pair.a as SceneClip;
    const b = pair.b as SceneClip;
    const timeline = withOption(pair.timeline, a.id, 'topPlays', false);
    expect(placeOffTip([cardOf(timeline, a.id)], ONLINE, 'horizontal')).toBe(NO_PLACE_TIP);
    expect(placeOffTip([cardOf(timeline, b.id)], ONLINE, 'horizontal')).toBeNull();
    expect(
      placeOffTip([cardOf(timeline, a.id), cardOf(timeline, b.id)], ONLINE, 'horizontal'),
    ).toBeNull();
  });
});

describe('the Player section’s reset', () => {
  it('leaves a typed place alone while the Place row is greyed, and puts every other value back', () => {
    const { timeline, card } = results();
    let typed = withOption(timeline, card.id, 'topPlays', false);
    typed = run(typed, { op: 'setPlayer', clips: [card.id], field: 'place', value: 7 }, CTX);
    typed = run(typed, { op: 'setPlayer', clips: [card.id], field: 'name', value: 'Typed' }, CTX);
    const off = cardOf(typed, card.id);
    const fields = fieldsToReset([off], ONLINE, 'horizontal');
    expect(fields).not.toContain('place');
    expect(fields).toContain('name');
    const reset = cardOf(run(typed, { op: 'resetPlayer', clips: [card.id], fields }, CTX), card.id);
    expect(reset.player).toEqual({ place: 7 });
  });

  it('puts the place back with the rest once the Place row is usable again', () => {
    const { card } = results();
    expect(fieldsToReset([card], ONLINE, 'horizontal')).toContain('place');
    // No clip shows a place: nothing to leave out.
    expect(fieldsToReset([], ONLINE, 'horizontal')).toContain('place');
  });
});

describe('a results card whose style shows the place for some beatmaps', () => {
  afterEach(() => setInstalledPacks([]));

  it('is judged with the beatmap values of the card', () => {
    const checked = validateStylePack(
      {
        format: 'osu-replay-director/style',
        formatVersion: 3,
        id: 'test:results.gated',
        type: 'results',
        name: 'Gated',
        version: '1.0.0',
        author: 'tester',
        license: 'CC0-1.0',
        box: { width: 1920, height: 1080, resize: 'scale' },
        place: { x: 0, y: 0 },
        scene: { natural: 4000, settle: 1000 },
        root: [
          {
            type: 'text',
            id: 'place',
            text: '{online.leaderboardRank.text}',
            x: 0,
            y: 0,
            size: 20,
            visible: 'beatmap.favourites == 5',
          },
        ],
      },
      [],
    );
    if (!checked.ok) throw new Error('the made-up pack is not sound');
    const { manifest, needs } = checked.pack;
    setInstalledPacks([{ sha256: 'b'.repeat(64), manifest, needs }]);
    const base = { ...results().card, styleId: manifest.id, options: {} };
    expect(drawsPlace({ ...base, beatmap: { favourites: 5 } }, ONLINE, 'horizontal')).toBe(true);
    expect(drawsPlace({ ...base, beatmap: { favourites: 4 } }, ONLINE, 'horizontal')).toBe(false);
  });
});
