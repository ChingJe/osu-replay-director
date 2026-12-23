/** The Beatmap section of the inspector, typed into on a stand-in document. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { BeatmapOverrides, SceneData, SceneKind } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import { clipBeatmapRows } from '../src/studio/panel/beatmap-data.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { FACTS, loadProject, newState } from './project-fixtures.ts';

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('getComputedStyle', () => ({}));
});
afterEach(() => vi.unstubAllGlobals());

const WEBSITE = sampleSceneData({ online: true, failed: false });

/** A card of the kind; a card's `n` is part of its id. */
function card(n: number, beatmap?: BeatmapOverrides, scene: SceneKind = 'beatmapCard'): SceneClip {
  const { timeline } = loadProject('k', builtinSceneLooks(), null, FACTS);
  const found = cardClipsOf(timeline).find((clip) => clip.scene === scene)!;
  return { ...found, id: `card-${n}`, ...(beatmap === undefined ? {} : { beatmap }) };
}

function panel(cards: SceneClip[], sceneData: SceneData | null = null) {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  const edit = vi.spyOn(state, 'edit').mockReturnValue({ ok: true } as never);
  const rows = clipBeatmapRows(
    { state, sceneData, websiteLine: () => null } as unknown as PanelContext,
    cards,
  ) as unknown as FakeElement[];
  FakeElement.body.append(...rows);
  const field = (name: string) =>
    FakeElement.body.querySelector(`[data-field="beatmap-${name}"]`)! as FakeElement & {
      value?: string;
    };
  const type = (name: string, text: string): void => {
    field(name).value = text;
    field(name).dispatch('change');
  };
  /** The text of a field: the one set last, else the one it was made with. */
  const text = (name: string): string =>
    field(name).value ?? field(name).getAttribute('value') ?? '';
  const status = () => FakeElement.body.querySelector('.select__btn')!;
  return { edit, rows, field, text, type, status };
}

const props = (rows: FakeElement[]): (string | null)[] =>
  rows.flatMap((row) => row.getAttribute('data-prop') ?? []);

describe('the Beatmap section', () => {
  it('lists the four values of a beatmap card, and is not there for a card that shows none', () => {
    const { rows } = panel([card(1)]);
    expect(rows[0]!.textContent).toBe('Beatmap');
    expect(props(rows)).toEqual([
      'beatmap:status',
      'beatmap:favourites',
      'beatmap:playCount',
      'beatmap:rankedDate',
    ]);
    expect(panel([card(1, undefined, 'results')]).rows).toEqual([]);
    const upright = { ...card(1), styleId: 'builtin:beatmapCard.arc-vertical' };
    expect(panel([upright]).rows).toEqual([]);
  });

  it('hints at the website’s values, and at none with a dash', () => {
    const online = WEBSITE.beatmap.online!;
    const known = panel([card(1)], WEBSITE);
    expect(known.text('favourites')).toBe('');
    expect(known.field('favourites').getAttribute('placeholder')).toBe(
      String(online.favouriteCount),
    );
    expect(known.status().textContent).toContain('Ranked');
    FakeElement.body.replaceChildren();
    const unknown = panel([card(1)]);
    for (const name of ['favourites', 'playCount', 'rankedDate']) {
      expect(unknown.field(name).getAttribute('placeholder')).toBe('—');
    }
    expect(unknown.status().textContent).toContain('—');
  });
});

describe('a value typed in the Beatmap section', () => {
  it.each([
    ['favourites', ' 1,234 ', 1234],
    ['playCount', '0', 0],
    ['rankedDate', '2019-3-5', '2019-03-05'],
    ['rankedDate', '2099-12-31', '2099-12-31'],
  ])('%s %j is written as %j', (field, text, value) => {
    const { edit, type } = panel([card(1)]);
    type(field, text);
    expect(edit.mock.calls).toEqual([[{ op: 'setBeatmap', clips: ['card-1'], field, value }]]);
  });

  it.each([
    ['favourites', '１２'],
    ['favourites', '-1'],
    ['favourites', '1.5'],
    ['favourites', 'none'],
    ['playCount', '1000000000'],
    ['rankedDate', '2023-02-29'],
    ['rankedDate', '２０２３-01-01'],
    ['rankedDate', '2006-12-31'],
    ['rankedDate', '2100-01-01'],
    ['rankedDate', '05/03/2019'],
  ])('%s %j is refused, and the field shows what it had', (name, text) => {
    const {
      edit,
      field,
      text: shown,
      type,
    } = panel([card(1, { favourites: 8, playCount: 9, rankedDate: '2011-12-13' })]);
    const had = shown(name);
    expect(had).not.toBe('');
    type(name, text);
    expect(edit).not.toHaveBeenCalled();
    expect(shown(name)).toBe(had);
    expect(field(name).getAttribute('aria-invalid')).toBe('true');
  });

  it('goes back to the data when the field is emptied or reset', () => {
    const { edit, type } = panel([card(1, { favourites: 8 })]);
    const back = { op: 'resetBeatmap', clips: ['card-1'], fields: ['favourites'] };
    type('favourites', '  ');
    const reset = FakeElement.body.querySelector('[data-studio="beatmap-reset-favourites"]')!;
    expect(reset.dataset.tip).toBe('Back to the data’s value');
    reset.click();
    expect(edit.mock.calls).toEqual([[back], [back]]);
  });

  it('is a status picked from the seven', () => {
    const { edit, status } = panel([card(1)], WEBSITE);
    status().click();
    const options = allOf(FakeElement.body, '[role="option"]');
    expect(options.map((option) => option.textContent)).toEqual([
      'Ranked',
      'Approved',
      'Qualified',
      'Loved',
      'Pending',
      'WIP',
      'Graveyard',
    ]);
    // The website's own status can be typed too: it then stays when the website's changes.
    options[0]!.click();
    expect(edit).toHaveBeenCalledWith({
      op: 'setBeatmap',
      clips: ['card-1'],
      field: 'status',
      value: 'ranked',
    });
  });
});

describe('several cards', () => {
  it('read Mixed where they differ, and are written together where they show the field', () => {
    const cards = [
      card(1, { status: 'loved', favourites: 8 }),
      card(2, { favourites: 8 }),
      card(3, undefined, 'results'),
    ];
    const { edit, text, type, status } = panel(cards);
    expect(status().textContent).toContain('Mixed');
    expect(text('favourites')).toBe('8');
    type('playCount', '5');
    expect(edit).toHaveBeenCalledWith({
      op: 'setBeatmap',
      clips: ['card-1', 'card-2'],
      field: 'playCount',
      value: 5,
    });
  });

  it('read Mixed in a field of theirs that differs, typed or not', () => {
    const { field, text } = panel([
      card(1, { favourites: 8, rankedDate: '2019-03-05' }),
      card(2, { favourites: 9 }),
    ]);
    for (const name of ['favourites', 'rankedDate']) {
      expect(text(name)).toBe('');
      expect(field(name).getAttribute('placeholder')).toBe('Mixed');
    }
    expect(field('playCount').getAttribute('placeholder')).toBe('—');
  });
});

describe('the date beside a status typed without one', () => {
  const dateOf = (cards: SceneClip[]) => {
    FakeElement.body.replaceChildren();
    const { rows, field } = panel(cards, WEBSITE);
    return {
      hint: field('rankedDate').getAttribute('placeholder'),
      tip: rows.at(-1)!.dataset.tip,
    };
  };
  const day = (): string => dateOf([card(1)]).hint!;

  it('is none, as the card writes none, and the tip says why', () => {
    expect(day()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const status of ['pending', 'wip', 'graveyard'] as const) {
      expect(dateOf([card(1, { status })])).toEqual({
        hint: '—',
        tip: 'Typed as YYYY-MM-DD. The status typed here has no date: the look leaves it out until one is typed.',
      });
    }
    expect(dateOf([card(1, { status: 'loved' })]).hint).toBe(day());
  });

  it('is named as the website’s next to a typed one', () => {
    const own = { status: 'graveyard', rankedDate: '2011-12-13' } as const;
    expect(dateOf([card(1, own)]).tip).toBe(
      `Typed as YYYY-MM-DD. Typed in. The website: ${day()}.`,
    );
  });

  it('reads Mixed when only some of the cards write one', () => {
    expect(dateOf([card(1, { status: 'wip' }), card(2)]).hint).toBe('Mixed');
    expect(dateOf([card(1, { status: 'wip' }), card(2, { status: 'pending' })]).hint).toBe('—');
  });
});

describe('the tip of a row', () => {
  const NONE = 'The website gives none: the look leaves it out until one is typed.';
  const tips = (cards: SceneClip[], data: SceneData | null = null): (string | undefined)[] => {
    const { rows } = panel(cards, data);
    return rows.slice(1).map((row) => row.dataset.tip);
  };

  it('says where the value is from, and how a date is typed', () => {
    expect(tips([card(1)], WEBSITE)).toEqual([
      'From the website.',
      'From the website.',
      'From the website.',
      'Typed as YYYY-MM-DD. From the website.',
    ]);
    expect(tips([card(1)])).toEqual([NONE, NONE, NONE, `Typed as YYYY-MM-DD. ${NONE}`]);
  });

  it('says the website’s value next to a typed one', () => {
    const own = { status: 'loved', favourites: 8, playCount: 9, rankedDate: '2011-12-13' } as const;
    const online = WEBSITE.beatmap.online!;
    expect(tips([card(1, own)], WEBSITE).slice(0, 3)).toEqual([
      'Typed in. The website: Ranked.',
      `Typed in. The website: ${online.favouriteCount}.`,
      `Typed in. The website: ${online.playCount}.`,
    ]);
    expect(tips([card(1, own)])).toEqual([
      'Typed in. The website: none.',
      'Typed in. The website: none.',
      'Typed in. The website: none.',
      'Typed as YYYY-MM-DD. Typed in. The website: none.',
    ]);
  });

  it('says how many of the selected cards show it', () => {
    const cards = [card(1), card(2), card(3, undefined, 'results')];
    expect(tips(cards)).toEqual([
      'Shown by 2 of the 3 selected clips.',
      'Shown by 2 of the 3 selected clips.',
      'Shown by 2 of the 3 selected clips.',
      'Typed as YYYY-MM-DD. Shown by 2 of the 3 selected clips.',
    ]);
  });
});
