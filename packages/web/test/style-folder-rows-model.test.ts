// What the Style section's rows decide without a screen: which styles the picker offers while a
// folder is watched, and what Install… and Open style folder… do to the project and to the link.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { quietFor, until } from '../../../test-support/timing.ts';
import type { StyleFolderState } from '@ord/core';
import { StyleLinks } from '../src/project/style-links.ts';
import type { StyleLinksPort } from '../src/project/style-links.ts';
import {
  setInstalledPacks,
  currentStyles,
  isDraftStyle,
} from '../src/render/pack/installed-packs.ts';
import { clipFolderTarget } from '../src/studio/style/clip-folder-target.ts';
import { openFolderItem } from '../src/studio/style/style-folder-commands.ts';
import { installedFolder } from '../src/studio/style/installed-folder.ts';
import { offeredStyles, shownDraftIds } from '../src/studio/panel/offered-styles.ts';
import { draftPack, settle, stateWithClip, styleOf } from './style-folder-fixtures.ts';

const LINK = 'e'.repeat(32);
const V1 = 'draft-5555555555555555:combo.mine';
const V2 = 'draft-6666666666666666:combo.mine';
const INSTALLED = 'mine:combo.mine';

function folder(shown: number): StyleFolderState {
  return {
    link: LINK,
    name: 'my-combo',
    kind: 'style',
    type: 'combo',
    revision: 1,
    versions: [
      { number: 1, styles: { '': V1 } },
      { number: 2, styles: { '': V2 } },
    ],
    shown,
    families: { '': [V1, V2] },
    problems: [],
    omitted: 0,
    shownLayout: null,
    applied: null,
  };
}

function port(state: StyleFolderState) {
  const stopped: string[] = [];
  const control: { gate: Promise<void> | null; show: StyleFolderState } = {
    gate: null,
    show: state,
  };
  const value: StyleLinksPort = {
    follow: async () => [state],
    drafts: async (except) => {
      await control.gate;
      return [draftPack(V1, '5'), draftPack(V2, '6')].filter(
        (pack) => !except.includes(pack.manifest.id),
      );
    },
    show: async () => control.show,
    useVersion: async () => ({ status: 'done', state }),
    stop: async (link) => {
      stopped.push(link);
    },
    onChanged: () => () => {},
  };
  return { value, stopped, control };
}

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe('the styles a picker offers while a folder is watched', () => {
  it('leave out the versions the folder made before, and keep the one shown and the one in use', async () => {
    const { state } = stateWithClip();
    const answered = port(folder(2));
    const links = new StyleLinks(() => 'p1', answered.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    expect(isDraftStyle(V1)).toBe(true);
    const all = currentStyles().stylesOf('combo');
    const ids = (inUse: string | null): string[] =>
      offeredStyles(all, inUse, shownDraftIds(links.states(), inUse), isDraftStyle)
        .map((entry) => entry.id)
        .filter((id) => id.startsWith('draft-'));
    // The version shown is offered; the older one only while it is the one in use.
    expect(ids(null)).toEqual([V2]);
    expect(ids(V1)).toEqual([V1]);
    links.dispose();
  });

  it('offer only the version in use to a clip of the folder while the version just shown is being loaded', async () => {
    const { state, id } = stateWithClip();
    const answered = port(folder(1));
    const links = new StyleLinks(() => 'p1', answered.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    await settle();
    expect(styleOf(state, id)).toBe(V1);
    const ids = (): string[] =>
      offeredStyles(
        currentStyles().stylesOf('combo'),
        styleOf(state, id),
        shownDraftIds(links.states(), styleOf(state, id)),
        isDraftStyle,
      )
        .map((entry) => entry.id)
        .filter((entry) => entry.startsWith('draft-'));
    // The folder shows version 2 while its drafts are still on the way: the clip is in version 1.
    let release: () => void = () => {};
    answered.control.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    answered.control.show = { ...folder(2), revision: 2 };
    await links.show(LINK, 2);
    expect(links.states()[0]!.shown).toBe(2);
    expect(styleOf(state, id)).toBe(V1);
    expect(ids()).toEqual([V1]);
    // Loaded: the clip is in version 2, and that is the one offered.
    release();
    await settle();
    expect(styleOf(state, id)).toBe(V2);
    expect(ids()).toEqual([V2]);
    links.dispose();
  });
});

describe('Install… on a folder', () => {
  it('draws what was in the folder in the installed style, in one step, and stops watching', async () => {
    const { state, id } = stateWithClip();
    const answered = port(folder(1));
    const links = new StyleLinks(() => 'p1', answered.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    await settle();
    expect(styleOf(state, id)).toBe(V1);
    const pack = draftPack(INSTALLED, '9');
    setInstalledPacks([pack]);
    // A project that refuses the change goes on watching the folder.
    const commit = vi.spyOn(state, 'commit').mockReturnValueOnce({ ok: false, reason: 'No room' });
    await expect(installedFolder(links, state, links.states()[0]!, pack)).rejects.toThrow(
      'No room',
    );
    expect(answered.stopped).toEqual([]);
    commit.mockRestore();
    await installedFolder(links, state, links.states()[0]!, pack);
    expect(styleOf(state, id)).toBe(INSTALLED);
    expect(state.undoLabel).toBe('Install my-combo');
    expect(answered.stopped).toEqual([LINK]);
    expect(links.states()).toEqual([]);
    links.dispose();
  });
});

describe('Open style folder…', () => {
  it.each(['Esc', 'another version'])(
    'waits for the drag in progress when its style is loaded (ended by %s)',
    async (end) => {
      const { state, id } = stateWithClip();
      const answered = port(folder(1));
      const links = new StyleLinks(() => 'p1', { ...answered.value, follow: async () => [] });
      links.attach(state);
      links.sync(false);
      await settle();
      const opened = { ok: true, value: { status: 'linked', state: folder(1) } };
      vi.stubGlobal('window', { ord: { invoke: async () => opened } });
      const before = styleOf(state, id);
      openFolderItem({
        type: 'combo',
        describeType: (type) => type,
        links,
        target: clipFolderTarget(state, [id], 'combo'),
        styleId: before,
      }).run({} as MouseEvent);
      state.preview({ layoutPresetId: 'dragged' });
      await until(() => isDraftStyle(V1));
      await quietFor(250);
      expect(state.dragging).toBe(true);
      expect(styleOf(state, id)).toBe(before);
      if (end === 'Esc') {
        state.cancel();
        await until(() => styleOf(state, id) === V1);
        expect(answered.stopped).toEqual([]);
      } else {
        state.reset(state.committed);
        await until(() => answered.stopped.length === 1);
        expect(styleOf(state, id)).toBe(before);
      }
      vi.unstubAllGlobals();
      links.dispose();
    },
  );
});
