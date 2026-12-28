/** The list of players looked up before and the selection: what has it closed, and what keeps it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { OsuKnownPlayer } from '@ord/core';
import { cardClipsOf, clipPlaces } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import { SAMPLE_USER } from '../../../test-support/scene-data.ts';
import { facts } from '../../core/test/edit-fixtures.ts';
import { newVideo } from '../../core/test/two-plays-fixtures.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { Studio } from '../src/studio/studio.ts';
import { ShownYear } from '../src/studio/panel/month-grid.ts';
import { clipPlayerRows } from '../src/studio/panel/player-data.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';
import { FACTS, loadProject, newState } from './project-fixtures.ts';

const monthYear = new ShownYear(() => undefined);

const call = vi.hoisted(() => vi.fn());
vi.mock('../src/ipc.ts', () => ({ call, onEvent: vi.fn(), IpcCallError: class extends Error {} }));
const fill = vi.hoisted(() => vi.fn());
vi.mock('../src/project/player-fill.ts', () => ({ fillPlayerIn: fill }));

const KNOWN: OsuKnownPlayer = {
  userId: 7,
  username: 'Invented Player',
  countryCode: null,
  globalRank: null,
  avatar: null,
  lookedUpAt: 0,
};

beforeEach(() => {
  installFakeDom();
  fill.mockReset();
  call.mockReset();
  call.mockImplementation(async () => [KNOWN]);
});
afterEach(() => vi.unstubAllGlobals());

/** The Player section of the clips `shown`, as the panel has it now. */
function drawRows(state: StudioState, shown: Parameters<typeof clipPlayerRows>[1]): void {
  const rows = clipPlayerRows(
    {
      state,
      sceneData: null,
      wantScenes: () => undefined,
      scenesLoad: () => null,
      undrawnLine: () => null,
      files: {},
      monthYear,
      websiteLine: () => null,
    } as unknown as PanelContext,
    shown,
  ) as unknown as FakeElement[];
  FakeElement.body.replaceChildren(...rows);
}

/** A project with two player cards, and the panel as it is drawn for its selection. */
function studio() {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  const card = cardClipsOf(state.timeline).find((clip) => clip.scene === 'playerCard')!;
  state.edit({ op: 'split', clips: [card.id], at: card.start + 1000, alone: true });
  const cards = () => cardClipsOf(state.timeline).filter((clip) => clip.scene === 'playerCard');
  const [a, b] = cards().map((clip) => clip.id) as [string, string];
  const other = cardClipsOf(state.timeline).find((clip) => clip.scene !== 'playerCard')!.id;

  const draw = (): void =>
    drawRows(
      state,
      cards().filter((clip) => state.selected.clips.includes(clip.id)),
    );
  const select = (...clips: string[]): void => {
    state.select({ clips });
    draw();
  };
  return { state, a, b, other, draw, select };
}

const list = (): FakeElement | null => FakeElement.body.querySelector('.player-fill');
const button = (): FakeElement => FakeElement.body.querySelector('[data-studio="player-fill"]')!;

async function open(): Promise<void> {
  button().click();
  await vi.waitFor(() => expect(list()!.querySelector('.player-fill__row')).not.toBeNull());
}

describe('the player list over selections', () => {
  it('has the kept player of the play the clip is of', async () => {
    const [first, second] = ['Ostrelle', 'Marlowick'].map((username, at) => ({
      value: { ...SAMPLE_USER, userId: 4_200_000_001 + at, username, avatarUrl: null },
      fetchedAt: 1,
    }));
    const empty = { boards: [], avatars: [], pictures: [] };
    const website = { ...empty, player: first!, others: [{ play: 2 as const, player: second! }] };
    const timeline = newVideo(facts({}), facts({}));
    const project = loadProject('k', builtinSceneLooks(), null, FACTS);
    const state = newState({ ...project, timeline, website });
    for (const [clip, player] of [
      ['player-info-1-clip', 'Ostrelle'],
      ['player-info-2-clip', 'Marlowick'],
    ] as const) {
      state.select({ clips: [clip] });
      drawRows(state, [clipPlaces(timeline).get(clip)!.clip as ElementClip]);
      await open();
      const kept = expect.objectContaining({ user: expect.objectContaining({ username: player }) });
      expect(call).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ kept }));
    }
  });

  it('stays closed when other clips with a Player section were selected in between', async () => {
    const { a, b, select } = studio();
    select(a);
    await open();
    select(b);
    expect(list()).toBeNull();
    select(a);
    expect(list()).toBeNull();
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });

  it('stays closed when the clips selected in between had no Player section', async () => {
    const { a, other, select } = studio();
    select(a);
    await open();
    select(other);
    expect(FakeElement.body.querySelector('[data-studio="player-fill"]')).toBeNull();
    select(a);
    expect(list()).toBeNull();
  });

  it('is closed by a clip added to the selection that has no Player section', async () => {
    const { a, other, select } = studio();
    select(a);
    await open();
    select(a, other);
    expect(button()).not.toBeNull();
    expect(list()).toBeNull();
    select(a);
    expect(list()).toBeNull();
  });

  it('is not brought into another project whose clip has the same id', async () => {
    const first = studio();
    first.select(first.a);
    await open();
    FakeElement.body.replaceChildren();
    const second = studio();
    expect(second.a).toBe(first.a);
    second.select(second.a);
    expect(list()).toBeNull();
  });

  it('stays through an edit and its undo, and fills the clips as they are then', async () => {
    const { state, a, b, select, draw } = studio();
    select(a, b);
    await open();
    const element = list();
    state.edit({ op: 'setPlayer', clips: [a], field: 'name', value: 'Typed' });
    draw();
    expect(list()).toBe(element);
    state.undo();
    draw();
    expect(list()).toBe(element);
  });

  it('is closed when the studio is left, also with its panel only hidden', async () => {
    const { a, select, draw } = studio();
    select(a);
    await open();
    // Stands for every part of an open studio: each property of it is itself, a call does nothing.
    const part: object = new Proxy(() => {}, { get: () => part, apply: () => undefined });
    const config = new Proxy(
      { state: { timeline: {} } },
      { get: (own, name) => (name in own ? Reflect.get(own, name) : part) as unknown },
    );
    const toggle = new FakeElement('button');
    toggle.append(new FakeElement('span'), new FakeElement('svg'));
    const studioPart = Object.assign(Object.create(Studio.prototype) as object, {
      open: true,
      config,
      button: toggle,
      layout: part,
      workspaces: part,
      nudging: part,
      monitor: part,
      timeline: part,
      preview: part,
      mixer: part,
    });
    Studio.prototype.toggle.call(studioPart as unknown as Studio);
    expect(list()).toBeNull();
    draw();
    expect(list()).toBeNull();
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });

  it('chooses for the clips of its latest drawing', async () => {
    const { state, a, b, select, draw } = studio();
    select(a, b);
    await open();
    state.edit({ op: 'setPlayer', clips: [a], field: 'name', value: 'Typed' });
    draw();
    list()!.querySelector('.player-fill__row')!.click();
    expect(fill).toHaveBeenCalledOnce();
    expect(fill.mock.calls[0]![0]).toMatchObject({
      userId: 7,
      target: { kind: 'clips', clips: [a, b] },
    });
  });
});
