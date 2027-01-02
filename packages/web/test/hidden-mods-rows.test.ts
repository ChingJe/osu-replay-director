/**
 * The Hide mods row of the inspector, on a stand-in document: which clips get it, the twelve
 * buttons and their state (pressed, not pressed, or Mixed when the cards selected differ), what a
 * click asks the studio for, and the row greyed with its choice kept while the card's Show mods
 * is off.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { SceneClip } from '@ord/core/edit';
import { clipsWithHideableMods, hiddenModsRows } from '../src/studio/panel/hidden-mods-rows.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { FACTS, loadProject, newState } from './project-fixtures.ts';

const MODS = ['NM', 'EZ', 'HD', 'DT', 'NC', 'HT', 'HR', 'FL', 'NF', 'SO', 'SD', 'PF'];

function cardsOf(kind: string, count: number): SceneClip[] {
  const project = loadProject('k', builtinSceneLooks(), null, FACTS);
  const cards = project.timeline.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === kind);
  expect(cards.length).toBeGreaterThanOrEqual(count);
  return cards.slice(0, count);
}

const plain = { kind: 'element', type: 'playerInfo', styleId: 'builtin:playerInfo.arc' };

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

const buttons = (row: FakeElement): FakeElement[] => allOf(row, '[data-hide-mod]');
const stateOf = (row: FakeElement, mod: string): string | null =>
  buttons(row)
    .find((button) => button.getAttribute('data-hide-mod') === mod)!
    .getAttribute('aria-pressed');

describe('the clips with a Hide mods row', () => {
  it('are the cards whose style reads the mods of the play, whatever the look', () => {
    const [beatmap] = cardsOf('beatmapCard', 1);
    const [results] = cardsOf('results', 1);
    expect(clipsWithHideableMods([beatmap!, results!, plain], 'horizontal')).toEqual([
      beatmap,
      results,
    ]);
  });

  it('leave out the clips that are not cards', () => {
    expect(
      clipsWithHideableMods([plain, { kind: 'playfield' }, { kind: 'media' }], 'horizontal'),
    ).toEqual([]);
    expect(
      hiddenModsRows(newState(loadProject('k', builtinSceneLooks(), null, FACTS)), [plain]),
    ).toEqual([]);
  });
});

describe('the Hide mods row', () => {
  const stateFor = () => newState(loadProject('k', builtinSceneLooks(), null, FACTS));

  it('has the twelve mods in order, none pressed for a card that hides none', () => {
    const [card] = cardsOf('beatmapCard', 1);
    const [row] = hiddenModsRows(stateFor(), [card!]);
    expect(
      buttons(row as unknown as FakeElement).map((b) => b.getAttribute('data-hide-mod')),
    ).toEqual(MODS);
    for (const mod of MODS) expect(stateOf(row as unknown as FakeElement, mod)).toBe('false');
    expect(row!.dataset.prop).toBe('hiddenMods');
    expect(row!.dataset.tip).toBe(
      'Mods this clip does not draw, whatever the play. NM is drawn for a play without mods. When every mod of the play is hidden, none is drawn.',
    );
  });

  it('presses the mods a card hides, and reads a value it does not know as none', () => {
    const [card] = cardsOf('results', 1);
    card!.hiddenMods = ['NM', 'FL', 'XX'];
    const [row] = hiddenModsRows(stateFor(), [card!]);
    const found = row as unknown as FakeElement;
    expect(MODS.filter((mod) => stateOf(found, mod) === 'true')).toEqual(['NM', 'FL']);
  });

  it('reads Mixed where cards differ, and a click hides the mod on every card', () => {
    const [first] = cardsOf('beatmapCard', 1);
    const [second] = cardsOf('results', 1);
    first!.hiddenMods = ['DT'];
    const state = stateFor();
    const edit = vi.spyOn(state, 'edit').mockResolvedValue(undefined as never);
    const [row] = hiddenModsRows(state, [first!, second!]);
    const found = row as unknown as FakeElement;
    expect(stateOf(found, 'DT')).toBe('mixed');
    expect(stateOf(found, 'HD')).toBe('false');
    buttons(found)
      .find((b) => b.getAttribute('data-hide-mod') === 'DT')!
      .click();
    expect(edit).toHaveBeenCalledWith({
      op: 'setHiddenMods',
      clips: [first!.id, second!.id],
      mods: ['DT'],
      hidden: true,
    });
  });

  it('shows the mod again with a click on a pressed button', () => {
    const [card] = cardsOf('beatmapCard', 1);
    card!.hiddenMods = ['HD'];
    const state = stateFor();
    const edit = vi.spyOn(state, 'edit').mockResolvedValue(undefined as never);
    const [row] = hiddenModsRows(state, [card!]);
    buttons(row as unknown as FakeElement)
      .find((b) => b.getAttribute('data-hide-mod') === 'HD')!
      .click();
    expect(edit).toHaveBeenCalledWith({
      op: 'setHiddenMods',
      clips: [card!.id],
      mods: ['HD'],
      hidden: false,
    });
  });

  it('is greyed with its choice kept while Show mods is off, and usable again when it is on', () => {
    const [card] = cardsOf('beatmapCard', 1);
    card!.hiddenMods = ['HR'];
    card!.options = { ...card!.options, showMods: false };
    const [off] = hiddenModsRows(stateFor(), [card!]);
    const greyed = off as unknown as FakeElement;
    expect(greyed.dataset.greyed).toBe('true');
    expect(buttons(greyed).every((b) => b.disabled)).toBe(true);
    expect(stateOf(greyed, 'HR')).toBe('true');
    card!.options = { ...card!.options, showMods: true };
    const [on] = hiddenModsRows(stateFor(), [card!]);
    expect((on as unknown as FakeElement).dataset.greyed).toBeUndefined();
    expect(buttons(on as unknown as FakeElement).every((b) => !b.disabled)).toBe(true);
  });
});
