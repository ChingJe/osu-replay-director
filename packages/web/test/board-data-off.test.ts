/**
 * The inspector's Data section of results cards that draw no place, built by `clipBoardDataRows`
 * on a stand-in document: with one card whose Top plays is off, every control is disabled and
 * shows the reason, and what the card stored is shown as it was; the other card's section can be
 * used and an edit reaches only it; with both selected, an edit of the section is written to both.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WEBSITE_SCORES, SAMPLE_SCENE_DATA, builtinSceneLooks } from '@ord/core';
import type { SceneData } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import type { StudioState } from '../src/project/studio-state.ts';
import { ModsDraft } from '../src/studio/panel/mods-draft.ts';
import { clipBoardDataRows } from '../src/studio/panel/board-data.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const NO_PLACE_TIP =
  'This clip’s look draws no place on the map, so these settings change nothing. They stay with the clip for when it does.';
const FAILED_TIP = 'A failed play has no place on the map.';
const ONLINE: SceneData = SAMPLE_SCENE_DATA;
const FAILED: SceneData = {
  ...ONLINE,
  play: { ...ONLINE.play, grade: 'F', pp: null, failed: { atMs: 58_000, fraction: 0.45 } },
  online: { ...ONLINE.online!, topPlayIndex: null },
};

beforeEach(() => {
  installFakeDom();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** A project with two results cards (the first cut in two). */
function twoCards(): { state: StudioState; a: string; b: string } {
  const state = newState(loadProject('replay:1', builtinSceneLooks(), projectMemory()));
  const results = cardClipsOf(state.timeline).find((card) => card.scene === 'results')!;
  const at = Math.round((results.start + results.duration / 2) / (1000 / 60)) * (1000 / 60);
  expect(state.edit({ op: 'split', clips: [results.id], at, alone: true }).ok).toBe(true);
  const [a, b] = cardClipsOf(state.timeline).filter((card) => card.scene === 'results');
  return { state, a: a!.id, b: b!.id };
}

const card = (state: StudioState, id: string): SceneClip =>
  cardClipsOf(state.timeline).find((entry) => entry.id === id)! as SceneClip;

/** Turns Top plays of card `id` off. */
function noTopPlays(state: StudioState, id: string): void {
  expect(
    state.edit({
      op: 'setLook',
      clips: [id],
      option: { key: 'topPlays', value: false },
    }).ok,
  ).toBe(true);
}

/** The section of `ids`, as the inspector draws it for `data`. */
function section(state: StudioState, ids: string[], data: SceneData = ONLINE): FakeElement[] {
  return clipBoardDataRows(
    state,
    ids.map((id) => card(state, id)),
    [],
    new ModsDraft(),
    data,
    () => null,
    WEBSITE_SCORES,
  ) as unknown as FakeElement[];
}

/** The buttons of the section's `Order` control. */
const orderButtons = (rows: FakeElement[]): FakeElement[] =>
  rows.flatMap((row) => allOf(row, '[data-segmented="leaderboard-order"] button'));

/** Every control of the section, whatever the row. */
const controls = (rows: FakeElement[]): FakeElement[] =>
  rows.flatMap((row) => allOf(row, 'button, input, select, textarea'));

describe('the Data section of a results card that draws no place', () => {
  it('has every control disabled, with the reason on the heading, the rows and the controls', () => {
    const { state, a } = twoCards();
    noTopPlays(state, a);
    const rows = section(state, [a]);
    expect(rows[0]!.textContent).toBe('Data');
    const all = controls(rows);
    expect(all.length).toBeGreaterThan(4);
    expect(all.every((control) => control.disabled)).toBe(true);
    expect(all.every((control) => control.dataset.tip === NO_PLACE_TIP)).toBe(true);
    for (const row of rows.filter((entry) => !entry.hidden)) {
      expect(row.dataset.tip).toBe(NO_PLACE_TIP);
      expect(row.classList.contains('studio-data--off')).toBe(true);
    }
    // The rows are all still there, with what the card stores.
    expect(rows.some((row) => row.dataset.prop === 'option:order')).toBe(true);
    expect(
      orderButtons(rows).find((button) => button.getAttribute('aria-checked') === 'true')?.dataset
        .value,
    ).toBe('pp');
  });

  it('does nothing when a control is used', () => {
    const { state, a } = twoCards();
    noTopPlays(state, a);
    const before = JSON.stringify(card(state, a));
    orderButtons(section(state, [a]))
      .find((button) => button.dataset.value === 'score')!
      .click();
    expect(JSON.stringify(card(state, a))).toBe(before);
  });

  it('is usable on a card that draws the place, and an edit reaches that card only', () => {
    const { state, a, b } = twoCards();
    noTopPlays(state, a);
    const rows = section(state, [b]);
    expect(controls(rows).every((control) => !control.disabled)).toBe(true);
    const aBefore = JSON.stringify(card(state, a));
    orderButtons(rows)
      .find((button) => button.dataset.value === 'score')!
      .click();
    expect(card(state, b).options.order).toBe('score');
    expect(JSON.stringify(card(state, a))).toBe(aBefore);
  });

  it('is usable for a selection of a card that draws none and one that does, and writes to both', () => {
    const { state, a, b } = twoCards();
    noTopPlays(state, a);
    const rows = section(state, [a, b]);
    expect(controls(rows).every((control) => !control.disabled)).toBe(true);
    orderButtons(rows)
      .find((button) => button.dataset.value === 'score')!
      .click();
    expect(card(state, a).options.order).toBe('score');
    expect(card(state, b).options.order).toBe('score');
  });

  it('is disabled for a selection in which no card draws a place', () => {
    const { state, a, b } = twoCards();
    noTopPlays(state, a);
    noTopPlays(state, b);
    const rows = section(state, [a, b]);
    expect(controls(rows).every((control) => control.disabled)).toBe(true);
  });

  it('is disabled with its own reason for a failed play whose card lists the best scores', () => {
    const { state, a } = twoCards();
    const rows = section(state, [a], FAILED);
    expect(controls(rows).every((control) => control.disabled)).toBe(true);
    expect(rows[0]!.dataset.tip).toBe(FAILED_TIP);
  });

  it('is left as it is when the play’s data is not there yet', () => {
    const { state, a } = twoCards();
    noTopPlays(state, a);
    const rows = clipBoardDataRows(
      state,
      [card(state, a)],
      [],
      new ModsDraft(),
      null,
      () => null,
      WEBSITE_SCORES,
    ) as unknown as FakeElement[];
    expect(controls(rows).every((control) => !control.disabled)).toBe(true);
  });
});
