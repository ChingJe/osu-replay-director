// What the follower does with the answers of the main process when no event comes after them, with
// a state that arrives while another is being prepared, and with a link that ends.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { until } from '../../../test-support/timing.ts';
import type { InstalledStylePack, StyleFolderState } from '@ord/core';
import { StyleLinks } from '../src/project/style-links.ts';
import type { StyleLinksPort } from '../src/project/style-links.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { draftPack, settle, stateWithClip, styleOf } from './style-folder-fixtures.ts';

const LINK = 'c'.repeat(32);
const V1 = 'draft-aaaaaaaaaaaaaaaa:combo.mine';
const V2 = 'draft-bbbbbbbbbbbbbbbb:combo.mine';
const PACKS = [draftPack(V1, '1'), draftPack(V2, '2')];

function folder(revision: number, shown: number): StyleFolderState {
  return {
    link: LINK,
    name: 'my-combo',
    kind: 'style',
    type: 'combo',
    revision,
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

/** A port whose answers the test gives, and whose `drafts` can be held back. */
function port(initial: StyleFolderState) {
  const calls: string[] = [];
  const control: {
    gate: Promise<void> | null;
    show: StyleFolderState;
    use: StyleFolderState;
    answer: 'done' | 'notWritten';
  } = { gate: null, show: initial, use: initial, answer: 'done' };
  const value: StyleLinksPort = {
    follow: async () => [initial],
    drafts: async (except) => {
      await control.gate;
      return PACKS.filter((pack: InstalledStylePack) => !except.includes(pack.manifest.id));
    },
    show: async () => control.show,
    useVersion: async () =>
      control.answer === 'done' ? { status: 'done', state: control.use } : { status: 'notWritten' },
    stop: async (link) => {
      calls.push(`stop ${link}`);
    },
    onChanged: () => () => {},
  };
  return { value, control, calls };
}

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe('the answers of the main process', () => {
  it('are used when no event follows: a version looked at, and a version put back in the folder', async () => {
    const { state, id } = stateWithClip();
    const link = port(folder(1, 1));
    const links = new StyleLinks(() => 'p1', link.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    await settle();
    expect(styleOf(state, id)).toBe(V1);
    // `‹` and `›`: the answer carries the state, and no event comes.
    link.control.show = folder(2, 2);
    await links.show(LINK, 2);
    await until(() => styleOf(state, id) === V2);
    expect(links.states()[0]!.shown).toBe(2);
    // `Use this version`: the answer is the state after the folder was written.
    link.control.use = folder(3, 1);
    expect(await links.useVersion(LINK, 1, false)).toBe('done');
    await until(() => styleOf(state, id) === V1);
    expect(links.states()[0]!.revision).toBe(3);
    // A link that was paused before anything was written: nothing is taken from the answer.
    link.control.answer = 'notWritten';
    link.control.use = folder(9, 2);
    expect(await links.useVersion(LINK, 2, false)).toBe('notWritten');
    expect(links.states()[0]!.revision).toBe(3);
    links.dispose();
  });
});

describe('a state that comes while another is being prepared', () => {
  it('takes the place of it: the project ends in the version of the newer one', async () => {
    const { state, id } = stateWithClip();
    const link = port(folder(1, 1));
    const links = new StyleLinks(() => 'p1', link.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    await settle();
    // Version 2 is asked to be shown while the drafts for it are held back; version 1 follows.
    let release: () => void = () => {};
    link.control.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    link.control.show = folder(2, 2);
    await links.show(LINK, 2);
    link.control.show = folder(3, 1);
    await links.show(LINK, 1);
    release();
    await settle();
    expect(links.states()[0]!.revision).toBe(3);
    expect(styleOf(state, id)).toBe(V1);
    links.dispose();
  });
});

describe('a link that ends', () => {
  it('is gone from the follower, and the main process is told, when the person stops watching it', async () => {
    const { state } = stateWithClip();
    const link = port(folder(1, 1));
    const links = new StyleLinks(() => 'p1', link.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    await links.stop(LINK);
    expect(link.calls).toEqual([`stop ${LINK}`]);
    expect(links.states()).toEqual([]);
    expect(links.linkOf(V1)).toBeNull();
    links.dispose();
  });
});
