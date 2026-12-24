/** The list of players looked up before: its button, its rows, the search, the keys, and what leaves it open. */
import type { KeptPlayer, OsuKnownPlayer } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import { FakeElement, documentListeners, installFakeDom } from './fake-dom.ts';

const call = vi.hoisted(() => vi.fn());
vi.mock('../src/ipc.ts', () => ({ call, onEvent: vi.fn(), IpcCallError: class extends Error {} }));

const { closePlayerFill, playerFill } = await import('../src/ui/player-fill-list.ts');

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
const listenToWindow = vi.fn();

beforeEach(() => {
  listenToWindow.mockReset();
  vi.stubGlobal('window', { addEventListener: listenToWindow });
  installFakeDom();
  ofProject = undefined;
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
let ofProject: KeptPlayer | undefined;

/** A panel with the section's heading in it, as a draw makes it. */
function panel(key: string, chosen: typeof choose = choose) {
  const parts = playerFill({
    key,
    kept: () => ofProject,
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

  it('is asked with the player the project keeps, when it keeps one', async () => {
    ofProject = { user: {} as never, fetchedAt: 1, pictures: [] };
    await opened();
    expect(call).toHaveBeenCalledExactlyOnceWith('osuApi.knownPlayers', { kept: ofProject });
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

  it('takes Esc for itself alone', async () => {
    const { search, body } = await opened();
    const outside = vi.fn();
    body.addEventListener('keydown', outside);
    search.dispatch('keydown', { key: 'Escape' });
    expect(body.querySelector('.player-fill')).toBeNull();
    expect(outside).not.toHaveBeenCalled();
  });

  it('closes by its button, and the button says so', async () => {
    const { button, body } = await opened();
    button.dispatch('click');
    expect(body.querySelector('.player-fill')).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('listens for nothing outside itself, so no press or lost window focus closes it', async () => {
    const { body, button, list } = await opened();
    expect(documentListeners).toEqual([]);
    expect(listenToWindow).not.toHaveBeenCalled();
    expect(body.querySelector('.player-fill')).toBe(list);
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps its text, scrolling and focus when its section is drawn again', async () => {
    const drawn = await opened();
    drawn.type('player');
    const [rows, row] = [drawn.list.querySelector('.player-fill__rows')!, drawn.rows()[1]!];
    rows.scrollTop = 40;
    rows.dispatch('scroll');
    for (const focused of [drawn.search, row]) {
      focused.focus();
      const redrawn = panel(`key ${keys - 1}`);
      // A browser forgets the scrolling of an element taken off the page and put back.
      rows.scrollTop = 0;
      await Promise.resolve();
      expect(redrawn.body.querySelector('.player-fill')).toBe(drawn.list);
      expect(redrawn.button.getAttribute('aria-expanded')).toBe('true');
      expect((drawn.search as unknown as { value: string }).value).toBe('player');
      expect(rows.scrollTop).toBe(40);
      expect(FakeElement.focused).toBe(focused);
    }
  });

  it('does not take back the focus that was given elsewhere', async () => {
    const drawn = await opened();
    drawn.search.dispatch('focusin');
    for (const elsewhere of [null, new FakeElement('input')]) {
      FakeElement.focused = elsewhere;
      const redrawn = panel(`key ${keys - 1}`);
      await Promise.resolve();
      expect(redrawn.body.querySelector('.player-fill')).toBe(drawn.list);
      expect(FakeElement.focused).toBe(elsewhere);
    }
  });

  it('is closed, not brought back, when it was off the page as its section is drawn', async () => {
    for (const between of [() => panel('another'), () => FakeElement.body.replaceChildren()]) {
      const drawn = await opened();
      between();
      const redrawn = panel(`key ${keys - 1}`);
      expect(redrawn.body.querySelector('.player-fill')).toBeNull();
      expect(drawn.button.getAttribute('aria-expanded')).toBe('false');
      expect(redrawn.button.getAttribute('aria-expanded')).toBe('false');
      redrawn.button.dispatch('click');
      expect(redrawn.body.querySelector('.player-fill')).not.toBeNull();
      expect(redrawn.body.querySelector('.player-fill')).not.toBe(drawn.list);
    }
  });

  it('closes when its screen is left', async () => {
    const { button, body } = await opened();
    closePlayerFill();
    expect(body.querySelector('.player-fill')).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    closePlayerFill();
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
    expect(FakeElement.focused).toBe(drawn.button);
  });

  it('says nothing of a failure once it was closed or left', async () => {
    const leaving = [
      (button: FakeElement) => button.dispatch('click'),
      () => FakeElement.body.replaceChildren(),
    ];
    for (const leave of leaving) {
      let fail: (error: Error) => void = () => {};
      call.mockImplementation(() => new Promise((_, reject) => (fail = reject)));
      const drawn = panel(`left ${keys++}`);
      drawn.button.dispatch('click');
      leave(drawn.button);
      const elsewhere = new FakeElement('input');
      FakeElement.focused = elsewhere;
      fail(new Error('no'));
      await nextTurn();
      expect(toast).not.toHaveBeenCalled();
      expect(FakeElement.focused).toBe(elsewhere);
      expect(drawn.button.getAttribute('aria-expanded')).toBe('false');
    }
  });

  it('stays open when the answer to an earlier opening fails', async () => {
    let fail: (error: Error) => void = () => {};
    call.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    const drawn = panel('again');
    drawn.button.dispatch('click');
    drawn.button.dispatch('click');
    drawn.button.dispatch('click');
    fail(new Error('no'));
    await vi.waitFor(() => expect(drawn.body.querySelector('.player-fill__row')).not.toBeNull());
    await nextTurn();
    expect(toast).not.toHaveBeenCalled();
    expect(drawn.body.querySelector('.player-fill')).not.toBeNull();
    expect(drawn.button.getAttribute('aria-expanded')).toBe('true');
  });

  it('leaves the focus elsewhere when the players cannot be read', async () => {
    call.mockRejectedValue(new Error('no'));
    const drawn = panel('failing elsewhere');
    drawn.button.dispatch('click');
    const elsewhere = new FakeElement('input');
    FakeElement.focused = elsewhere;
    await vi.waitFor(() => expect(toast).toHaveBeenCalled());
    expect(drawn.body.querySelector('.player-fill')).toBeNull();
    expect(FakeElement.focused).toBe(elsewhere);
  });
});
