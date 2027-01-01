/** The rows of the inspector's Player section, typed into on a stand-in document. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pairCard } from '../../core/test/two-plays-card-fixtures.ts';
import { SAMPLE_USER } from '../../../test-support/scene-data.ts';
import { DEFAULT_BOARD_QUERY, SAMPLE_SCENE_DATA, builtinSceneLooks } from '@ord/core';
import type { BoardQuery, SceneData } from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { ShownYear } from '../src/studio/panel/month-grid.ts';
import { clipPlayerRows } from '../src/studio/panel/player-data.ts';
import type { ScenesLoad } from '../src/studio/preview/scene-asks.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';
import { FACTS, loadProject, newState } from './project-fixtures.ts';

const monthYear = new ShownYear(() => undefined);

const call = vi.hoisted(() => vi.fn());
vi.mock('../src/ipc.ts', () => ({ call, onEvent: vi.fn(), IpcCallError: class extends Error {} }));

/** A results card style of a pack that shows the pp this play adds (no built-in one does). */
const GAIN_STYLE = vi.hoisted(() => 'test:results.gain');
/** A leaderboard style of a pack that shows the place in the Player section (no built-in one does). */
const PLACE_STYLE = vi.hoisted(() => 'test:leaderboard.place');
vi.mock('../src/render/pack/installed-packs.ts', async (original) => {
  const { BUILTIN_STYLES, registryWithPacks } = await import('@ord/core');
  const { PAIR } = await import('../../core/test/two-plays-card-fixtures.ts');
  const styles = registryWithPacks(BUILTIN_STYLES, [
    {
      id: GAIN_STYLE,
      type: 'results',
      name: 'Gain',
      needs: ['online'],
      players: ['ppGain'],
      options: [],
    },
    {
      id: PLACE_STYLE,
      type: 'leaderboard',
      name: 'Place',
      needs: ['online'],
      players: ['place'],
      options: [],
    },
    PAIR,
  ]);
  return {
    ...(await original<typeof import('../src/render/pack/installed-packs.ts')>()),
    currentStyles: () => styles,
  };
});

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

function panel(player?: SceneClip['player']) {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  const card = cardClipsOf(state.timeline).find((clip) => clip.scene === 'playerCard')!;
  if (player !== undefined) card.player = player;
  const edit = vi.spyOn(state, 'edit').mockReturnValue({ ok: true } as never);
  const rows = clipPlayerRows(
    {
      state,
      sceneData: null,
      sceneDataFor: () => null,
      playEndPlace: () => null,
      wantScenes: () => undefined,
      scenesLoad: () => null,
      undrawnLine: () => null,
      files: {},
      monthYear,
      websiteLine: () => null,
    } as unknown as PanelContext,
    [card],
  ) as unknown as FakeElement[];
  FakeElement.body.append(...rows);
  const field = (name: string) => FakeElement.body.querySelector(`[data-field="player-${name}"]`)!;
  const type = (name: string, text: string): void => {
    (field(name) as unknown as { value: string }).value = text;
    field(name).dispatch('change');
    field(name).dispatch('blur');
  };
  return { id: card.id, edit, field, type, state };
}

describe('a value typed in the Player section', () => {
  it('is written once, though the field is left twice', () => {
    const { id, edit, type } = panel();
    type('name', '  Someone ');
    expect(edit.mock.calls).toEqual([
      [{ op: 'setPlayer', clips: [id], field: 'name', value: 'Someone' }],
    ]);
  });

  it('is put back when it is not one of the field, and a rank may be none', () => {
    const { id, edit, field, type } = panel({ globalRank: 12 });
    type('globalRank', '１２');
    expect((field('globalRank') as unknown as { value: string }).value).toBe('12');
    expect(field('globalRank').getAttribute('aria-invalid')).toBe('true');
    type('level', 'none');
    expect(edit).not.toHaveBeenCalled();
    type('globalRank', 'none');
    expect(edit).toHaveBeenLastCalledWith({
      op: 'setPlayer',
      clips: [id],
      field: 'globalRank',
      value: null,
    });
  });

  it('goes back to the data when the field is emptied or reset', () => {
    const { id, edit, type } = panel({ name: 'Someone' });
    const back = { op: 'resetPlayer', clips: [id], fields: ['name'] };
    type('name', ' ');
    FakeElement.body.querySelector('[data-studio="player-reset-name"]')!.click();
    expect(edit.mock.calls).toEqual([[back], [back]]);
  });
});

describe('a card of two plays', () => {
  const online = { name: 'Ostrelle', online: { ...SAMPLE_USER, globalRank: 11 } };
  const other = { name: 'Marlowick', online: { ...SAMPLE_USER, globalRank: 22 } };
  const open = (card: SceneClip) => {
    const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
    const edit = vi.spyOn(state, 'edit').mockReturnValue({ ok: true } as never);
    const dataOf = (player: object) =>
      ({ ...SAMPLE_SCENE_DATA, player: { ...SAMPLE_SCENE_DATA.player, ...player } }) as SceneData;
    const rows = clipPlayerRows(
      {
        state,
        sceneData: dataOf(online),
        secondSceneData: dataOf(other),
        playNames: [
          { play: 1, name: 'Ostrelle · HD' },
          { play: 2, name: 'Marlowick · HR' },
        ],
        files: {},
        monthYear,
        scenesLoad: () => null,
      } as unknown as PanelContext,
      [card],
    ) as unknown as FakeElement[];
    FakeElement.body.append(...rows);
    const heads = rows.filter((row) => row.getAttribute('data-studio') === 'player');
    return { edit, heads: heads.map((head) => head.textContent) };
  };
  const fieldOf = (name: string) =>
    FakeElement.body.querySelector(`[data-field="${name}"]`)! as FakeElement & { value: string };

  it('has a section for each player, the left one first, each with its own values', () => {
    const card = {
      ...pairCard('card', 0, null, { 'left-play': 'second' }),
      player: { name: 'Typed One' },
    };
    const { heads, edit } = open(card);
    expect(heads).toEqual(['Player: Marlowick · HR', 'Player: Ostrelle · HD']);
    expect(fieldOf('player-name').getAttribute('value')).toBe('Typed One');
    expect(fieldOf('player2-name').getAttribute('value')).toBe('');
    expect(fieldOf('player2-name').getAttribute('placeholder')).toBe('Marlowick');
    fieldOf('player2-name').value = 'Typed Two';
    fieldOf('player2-name').dispatch('change');
    FakeElement.body.querySelector('[data-studio="player-reset-name"]')!.click();
    expect(edit.mock.calls).toEqual([
      [{ op: 'setPlayer', clips: ['card'], play: 2, field: 'name', value: 'Typed Two' }],
      [{ op: 'resetPlayer', clips: ['card'], fields: ['name'] }],
    ]);
  });
});

describe('filling in from the section’s heading', () => {
  it('asks for the players, then for the pictures the card shows of the one chosen', async () => {
    call.mockImplementation(async (channel: string) =>
      channel === 'osuApi.knownPlayers'
        ? [
            {
              userId: 7,
              username: 'Invented Player',
              countryCode: 'NO',
              globalRank: 1,
              avatar: null,
              lookedUpAt: 0,
            },
          ]
        : new Promise(() => {}),
    );
    panel();
    FakeElement.body.querySelector('[data-studio="player-fill"]')!.click();
    await vi.waitFor(() =>
      expect(FakeElement.body.querySelector('.player-fill__row')).not.toBeNull(),
    );
    FakeElement.body.querySelector('.player-fill__row')!.click();
    expect(call).toHaveBeenLastCalledWith('osuApi.copyPlayer', {
      userId: 7,
      pictures: ['avatar', 'cover', 'badges'],
    });
  });

  it('has no button where the clips show only the place, which a fill does not write', () => {
    const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
    state.edit({ op: 'addElement', type: 'text', at: 0 });
    const text = elementClipsOf(state.timeline).find((clip) => clip.type === 'text')!;
    const drawn = (written: string): FakeElement => {
      const clip = { ...text, options: { ...text.options, text: written } } as typeof text;
      const rows = clipPlayerRows(
        {
          state,
          sceneData: null,
          sceneDataFor: () => null,
          playEndPlace: () => null,
          wantScenes: () => undefined,
          scenesLoad: () => null,
          undrawnLine: () => null,
          files: {},
          monthYear,
          websiteLine: () => null,
        } as unknown as PanelContext,
        [clip],
      ) as unknown as FakeElement[];
      FakeElement.body.replaceChildren(...rows);
      expect(FakeElement.body.querySelector('[data-studio="player"]')).not.toBeNull();
      return FakeElement.body;
    };
    expect(drawn('{rank}').querySelector('[data-studio="player-fill"]')).toBeNull();
    expect(drawn('{player} {rank}').querySelector('[data-studio="player-fill"]')).not.toBeNull();
  });
});

describe('the hints of the place and the pp gain', () => {
  /** The scene data of a board ranked by score gives the play place 3, every other board place 7. */
  const placed = (rank: number): SceneData => ({
    ...SAMPLE_SCENE_DATA,
    online: { ...SAMPLE_SCENE_DATA.online!, leaderboardRank: rank },
  });
  const dataFor = (query: Readonly<BoardQuery>): SceneData =>
    placed(query.order === 'score' ? 3 : 7);

  function hints(
    orders: readonly ('pp' | 'score')[],
    topPlays: readonly unknown[] = [],
    styleId?: string,
  ) {
    const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
    const first = cardClipsOf(state.timeline).find((clip) => clip.scene === 'results')!;
    const cards = orders.map((order, at) => ({
      ...first,
      id: `card-${at}`,
      options: { ...first.options, order },
      ...(styleId === undefined ? {} : { styleId }),
      ...(topPlays[at] === undefined ? {} : { topPlays: topPlays[at] }),
    })) as unknown as SceneClip[];
    const rows = clipPlayerRows(
      {
        state,
        sceneData: dataFor(DEFAULT_BOARD_QUERY),
        sceneDataFor: dataFor,
        playEndPlace: () => 9,
        files: {},
        monthYear,
        websiteLine: () => null,
      } as unknown as PanelContext,
      cards,
    ) as unknown as FakeElement[];
    const hint = (field: string) =>
      rows
        .flatMap((row) => [row, ...row.querySelectorAll(`[data-field="player-${field}"]`)])
        .find((node) => node.getAttribute('data-field') === `player-${field}`)
        ?.getAttribute('placeholder');
    return { place: hint('place'), gain: hint('ppGain') };
  }

  it('hints the place the card’s own board gives, not the default board’s', () => {
    expect(hints(['score']).place).toBe('3');
    expect(hints(['pp']).place).toBe('7');
  });

  it('gives no place as a hint where the selected cards would show different ones', () => {
    expect(hints(['score', 'pp']).place).toBe('—');
    expect(hints(['score', 'score']).place).toBe('3');
  });

  it('gives no pp gain as a hint where the selected cards would show different ones', () => {
    const own = { edits: {}, added: [] };
    const listed = { edits: { 's:1642': { pp: 100 } }, added: [] };
    expect(hints(['pp', 'pp'], [own, own], GAIN_STYLE).gain).toMatch(/\d/);
    expect(hints(['pp', 'pp'], [own, listed], GAIN_STYLE).gain).toBe('—');
  });
});

it('hints the place a leaderboard’s own rows give', () => {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  const first = elementClipsOf(state.timeline).find((clip) => clip.type === 'leaderboard')!;
  const board = (rows?: ElementClip['rows']): ElementClip => ({
    ...first,
    styleId: PLACE_STYLE,
    options: {},
    ...(rows === undefined ? {} : { rows }),
  });
  const hint = (clip: ElementClip) => {
    const rows = clipPlayerRows(
      {
        state,
        // As for a failed play or a player the website does not know: a card would have no place.
        sceneData: { ...SAMPLE_SCENE_DATA, online: null },
        sceneDataFor: () => ({ ...SAMPLE_SCENE_DATA, online: null }),
        playEndPlace: (query: Readonly<BoardQuery>) =>
          query.rows?.edits['s:1']?.shown === false ? 6 : 7,
        files: {},
        monthYear,
        websiteLine: () => null,
      } as unknown as PanelContext,
      [clip],
    ) as unknown as FakeElement[];
    return rows
      .flatMap((row) => [row, ...row.querySelectorAll('[data-field="player-place"]')])
      .find((node) => node.getAttribute('data-field') === 'player-place')
      ?.getAttribute('placeholder');
  };
  expect(hint(board())).toBe('7');
  expect(hint(board({ edits: { 's:1': { shown: false } }, added: [] }))).toBe('6');
});

describe('the tip of a row the data has no value for', () => {
  function tipOf(
    sceneData: SceneData | null,
    load: ScenesLoad = 'loading',
    player?: SceneClip['player'],
    field = 'globalRank',
  ): string | undefined {
    const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
    const card = cardClipsOf(state.timeline).find((clip) => clip.scene === 'playerCard')!;
    if (player !== undefined) card.player = player;
    const rows = clipPlayerRows(
      {
        state,
        sceneData,
        sceneDataFor: () => sceneData,
        playEndPlace: () => null,
        wantScenes: () => undefined,
        scenesLoad: () => load,
        undrawnLine: () => null,
        files: {},
        monthYear,
        websiteLine: () => null,
      } as unknown as PanelContext,
      [card],
    ) as unknown as FakeElement[];
    return rows.find((row) => row.dataset.prop === `player:${field}`)?.dataset.tip;
  }

  it('says the values are not known yet while the play is loading', () => {
    expect(tipOf(null)).toBe('The play is still loading: its values are not known yet.');
  });

  it('says the website gives none once the play is loaded without one', () => {
    const none = { ...SAMPLE_SCENE_DATA, player: { ...SAMPLE_SCENE_DATA.player, online: null } };
    expect(tipOf(none)).toBe('The website gives none: the look leaves it out until one is typed.');
  });

  it('says so when the play could not be loaded, and never that the website or the replay gives none', () => {
    const failed = 'The play’s values could not be loaded.';
    expect(tipOf(null, 'failed')).toBe(failed);
    expect(tipOf(null, 'failed', undefined, 'name')).toBe(failed);
  });

  it('says the play is loading while the data is there but the preview is not made yet', () => {
    expect(tipOf(null, null)).toBe('The play is still loading: its values are not known yet.');
  });

  it('says of a value typed in that the website’s is not known only while the play loads', () => {
    const typed = { globalRank: 12 };
    expect(tipOf(null, 'loading', typed)).toBe('Typed in. The website: not known yet.');
    expect(tipOf(null, 'failed', typed)).toBe('Typed in. The website: not loaded.');
  });
});

describe('the play’s values the section shows', () => {
  function asksFor(sceneData: SceneData | null, text?: string): number {
    const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
    const card = cardClipsOf(state.timeline).find((clip) => clip.scene === 'playerCard')!;
    state.edit({ op: 'addElement', type: 'text', at: 0 });
    const added = elementClipsOf(state.timeline).find((clip) => clip.type === 'text')!;
    const clip = text === undefined ? card : { ...added, options: { ...added.options, text } };
    const wantScenes = vi.fn();
    clipPlayerRows(
      {
        state,
        sceneData,
        sceneDataFor: () => sceneData,
        playEndPlace: () => null,
        wantScenes,
        scenesLoad: () => null,
        undrawnLine: () => null,
        files: {},
        monthYear,
        websiteLine: () => null,
      } as unknown as PanelContext,
      [clip],
    );
    return wantScenes.mock.calls.length;
  }

  it('are asked for when the section is drawn without them', () => {
    expect(asksFor(null)).toBe(1);
    expect(asksFor(null, '{rank}')).toBe(1);
  });

  it('are not asked for once they are there, or by a clip that shows no player', () => {
    expect(asksFor(SAMPLE_SCENE_DATA)).toBe(0);
    expect(asksFor(null, 'Hello')).toBe(0);
  });
});
