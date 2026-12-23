/** The list of players looked up before: its button, its rows, the search, the keys and staying open across a redraw. */
import type { OsuKnownPlayer } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, fireOnDocument, installFakeDom } from './fake-dom.ts';

const call = vi.hoisted(() => vi.fn());
vi.mock('../src/ipc.ts', () => ({ call, onEvent: vi.fn(), IpcCallError: class extends Error {} }));

const { playerFill } = await import('../src/ui/player-fill-list.ts');

const player = (userId: number, username: string, patch: Partial<OsuKnownPlayer> = {}) => ({
  userId,
  username,
  countryCode: 'NO',
  globalRank: 1234,
  avatar: null,
  lookedUpAt: new Date(2026, 11, 20, 12).getTime(),
  ...patch,
});

let known: OsuKnownPlayer[];
const choose = vi.fn();
const toast = vi.fn();

beforeEach(() => {
  installFakeDom();
  choose.mockReset();
  toast.mockReset();
  known = [
    player(2, 'Later <b>Player</b>', { avatar: 'a'.repeat(64) }),
    player(1, 'earlier player', { countryCode: null, globalRank: null }),
  ];
  call.mockReset();
  call.mockImplementation(async () => known);
});

afterEach(() => vi.unstubAllGlobals());

let keys = 0;

/** A panel with the section's heading in it, as a draw makes it. */
function panel(key: string, chosen: typeof choose = choose) {
  const parts = playerFill({
    key,
    marker: ['data-studio', 'player-fill'],
    choose: chosen,
    toast,
  });
  const button = parts.button as unknown as FakeElement;
  const head = new FakeElement('div');
  head.append(button);
  const body = new FakeElement('div');
  body.append(...([head, ...parts.under(head as unknown as HTMLElement)] as FakeElement[]));
  FakeElement.body.replaceChildren(body);
  return { button, head, body };
}

async function opened() {
  const drawn = panel(`key ${keys++}`);
  drawn.button.dispatch('click');
  await vi.waitFor(() => expect(call).toHaveBeenCalled());
  await Promise.resolve();
  const list = drawn.body.querySelector('.player-fill')!;
  const search = list.querySelector('input')!;
  const rows = () => list.querySelectorAll('.player-fill__row');
  const type = (text: string): void => {
    (search as unknown as { value: string }).value = text;
    search.dispatch('input');
  };
  return { ...drawn, list, search, rows, type };
}

const text = (element: FakeElement, selector: string): string | undefined =>
  element.querySelector(selector)?.textContent;

describe('the list of players looked up before', () => {
  it('asks only when opened, and opens under the heading with the search focused', async () => {
    const drawn = panel('closed');
    expect(call).not.toHaveBeenCalled();
    expect(drawn.button.getAttribute('aria-expanded')).toBe('false');
    expect(drawn.button.getAttribute('data-tip')).toBe('Fill in from a player looked up before');
    const { button, head, list, search, body } = await opened();
    expect(call).toHaveBeenCalledExactlyOnceWith('osuApi.knownPlayers', {});
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(body.children.indexOf(list)).toBe(body.children.indexOf(head) + 1);
    expect(FakeElement.focused).toBe(search);
    expect(search.getAttribute('placeholder')).toBe('Find a player');
  });

  it('writes each player as given: the name as text, the country and rank known, the date', async () => {
    const { rows } = await opened();
    const [first, second] = rows();
    expect(text(first!, '.player-fill__name')).toBe('Later <b>Player</b>');
    expect(text(first!, '.player-fill__where')).toBe('NO · #1,234');
    expect(text(first!, '.player-fill__day')).toBe('20 Dec 2026');
    expect(first!.querySelector('img')!.getAttribute('src')).toBe(
      `ord://picture/${'a'.repeat(64)}`,
    );
    expect(text(second!, '.player-fill__where')).toBeUndefined();
    expect(second!.querySelector('img')).toBeNull();
    expect(text(second!, '.player-fill__face')).toBe('E');
  });

  it('finds by name, whatever the case', async () => {
    const { rows, type } = await opened();
    type('  EARLIER ');
    expect(rows().map((row) => text(row, '.player-fill__name'))).toEqual(['earlier player']);
    type('');
    expect(rows()).toHaveLength(2);
  });

  it('says when nobody has that name, and when nobody was looked up', async () => {
    const found = await opened();
    found.type('nobody');
    expect(text(found.list, '.player-fill__none')).toBe('No player by that name.');
    known = [];
    const empty = await opened();
    expect(text(empty.list, '.player-fill__none')).toBe(
      'No player has been looked up on this computer yet.',
    );
  });

  it('chooses a row, closes and gives the focus back to the button', async () => {
    const { rows, body, button } = await opened();
    rows()[1]!.dispatch('click');
    expect(choose).toHaveBeenCalledExactlyOnceWith(known[1]);
    expect(body.querySelector('.player-fill')).toBeNull();
    expect(FakeElement.focused).toBe(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('moves with the arrows, chooses with Enter and closes with Esc', async () => {
    const { rows, search, body, button } = await opened();
    search.dispatch('keydown', { key: 'ArrowDown' });
    expect(FakeElement.focused).toBe(rows()[0]);
    rows()[0]!.dispatch('keydown', { key: 'ArrowDown' });
    expect(FakeElement.focused).toBe(rows()[1]);
    rows()[1]!.dispatch('keydown', { key: 'ArrowUp' });
    rows()[0]!.dispatch('keydown', { key: 'ArrowUp' });
    expect(FakeElement.focused).toBe(search);
    search.dispatch('keydown', { key: 'Escape' });
    expect(body.querySelector('.player-fill')).toBeNull();
    expect(FakeElement.focused).toBe(button);
    expect(choose).not.toHaveBeenCalled();

    const again = await opened();
    again.type('later');
    again.search.dispatch('keydown', { key: 'Enter' });
    expect(choose).toHaveBeenCalledExactlyOnceWith(known[0]);
  });

  it('closes by the button, and by a press outside it', async () => {
    const first = await opened();
    first.button.dispatch('click');
    expect(first.body.querySelector('.player-fill')).toBeNull();

    const second = await opened();
    fireOnDocument('pointerdown', { target: second.rows()[0] });
    fireOnDocument('pointerup');
    fireOnDocument('pointerdown', { target: FakeElement.body });
    fireOnDocument('pointerup');
    await vi.waitFor(() => expect(second.body.querySelector('.player-fill')).toBeNull());
    expect(second.button.getAttribute('aria-expanded')).toBe('false');
  });

  it('stays until a press outside it has been delivered, so that nothing under it moves', async () => {
    for (const release of ['pointerup', 'pointercancel']) {
      const drawn = await opened();
      fireOnDocument('pointerdown', { target: FakeElement.body });
      expect(drawn.body.querySelector('.player-fill')).not.toBeNull();
      fireOnDocument(release);
      // The click of this press is still to come.
      expect(drawn.body.querySelector('.player-fill')).not.toBeNull();
      await vi.waitFor(() => expect(drawn.body.querySelector('.player-fill')).toBeNull());
    }
  });

  it('leaves the focus to what was pressed, also when the section is drawn again meanwhile', async () => {
    const drawn = panel('pressed');
    drawn.button.dispatch('click');
    await Promise.resolve();
    drawn.body.querySelector('input')!.dispatch('focusin');
    fireOnDocument('pointerdown', { target: FakeElement.body });
    FakeElement.focused = null;
    panel('pressed');
    await Promise.resolve();
    expect(FakeElement.focused).toBeNull();
    fireOnDocument('pointerup');
  });

  it('stays open, with the focus, when its section is drawn again', async () => {
    const drawn = panel('again');
    drawn.button.dispatch('click');
    await Promise.resolve();
    const list = drawn.body.querySelector('.player-fill')!;
    const search = list.querySelector('input')!;
    search.dispatch('focusin');
    const redrawn = panel('again');
    await Promise.resolve();
    expect(redrawn.body.querySelector('.player-fill')).toBe(list);
    expect(redrawn.button.getAttribute('aria-expanded')).toBe('true');
    expect(FakeElement.focused).toBe(search);
    expect(panel('another').body.querySelector('.player-fill')).toBeNull();
  });

  it('chooses with the options of the latest drawing of its section', async () => {
    const drawn = panel('newer');
    drawn.button.dispatch('click');
    await vi.waitFor(() => expect(drawn.body.querySelector('.player-fill__row')).not.toBeNull());
    const newer = vi.fn();
    const redrawn = panel('newer', newer);
    redrawn.body.querySelector('.player-fill__row')!.dispatch('click');
    expect(newer).toHaveBeenCalledExactlyOnceWith(known[0]);
    expect(choose).not.toHaveBeenCalled();
    expect(FakeElement.focused).toBe(redrawn.button);
  });

  it('closes and says why when the players cannot be read', async () => {
    call.mockRejectedValue(new Error('no'));
    const drawn = panel('failing');
    drawn.button.dispatch('click');
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(expect.any(String), 'error'));
    expect(drawn.body.querySelector('.player-fill')).toBeNull();
  });
});
