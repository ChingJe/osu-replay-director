// The follower of the style folders: which states it takes, which it ignores, and what it asks
// of the main process as the project changes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { until } from '../../../test-support/timing.ts';
import type { StyleFolderState } from '@ord/core';
import { StyleLinks } from '../src/project/style-links.ts';
import type { StyleLinksPort } from '../src/project/style-links.ts';
import { addDraftPacks, setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { carriesTo } from '../src/project/style-folder-target.ts';
import { draftPack, settle, stateWithClip, styleOf } from './style-folder-fixtures.ts';

const LINK = 'a'.repeat(32);
const V1 = 'draft-1111111111111111:combo.mine';
const V2 = 'draft-2222222222222222:combo.mine';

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

/** A port that records what it was asked and answers from `answer`. */
function port(answer: { states: StyleFolderState[]; fail: boolean; failFollow?: boolean }) {
  const asked: string[] = [];
  const stopped: string[] = [];
  let send: ((state: StyleFolderState) => void) | null = null;
  const value: StyleLinksPort = {
    follow: async (project, carry) => {
      asked.push(`follow ${String(project)} ${String(carry)}`);
      if (answer.failFollow === true) throw new Error('no answer');
      return answer.states;
    },
    drafts: async () => {
      if (answer.fail) throw new Error('no drafts');
      return PACKS;
    },
    show: async () => folder(9, 1),
    useVersion: async () => ({ status: 'unsaved' }),
    stop: async (link) => {
      stopped.push(link);
    },
    onChanged: (listener) => {
      send = listener;
      return () => {
        send = null;
      };
    },
  };
  return { value, asked, stopped, emit: (state: StyleFolderState) => send?.(state) };
}

beforeEach(() => setInstalledPacks([]));
afterEach(() => setInstalledPacks([]));

describe('the follower of the style folders', () => {
  it('asks for the links of the project when it opens, and puts the version shown in it', async () => {
    const { state, id } = stateWithClip();
    // The clip was drawn in version 1; the state shows version 2.
    const answer = { states: [folder(1, 2)], fail: false };
    const link = port(answer);
    const links = new StyleLinks(() => 'p1', link.value);
    state.edit({ op: 'setLook', clips: [id], styleId: 'builtin:combo.arc' });
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    expect(link.asked).toEqual(['follow p1 false']);
    // Not a clip of the link, so it is as it was.
    expect(styleOf(state, id)).toBe('builtin:combo.arc');
    links.dispose();
  });

  it('follows none for a draft begun in place of the project, and gives none to its file', async () => {
    let id: string | null = 'p1';
    const answer = { states: [folder(1, 1)], fail: false };
    const link = port(answer);
    const links = new StyleLinks(() => id, link.value);
    links.attach(stateWithClip().state);
    links.sync(false);
    await until(() => links.states().length === 1);
    id = null;
    answer.states = [];
    links.startOver();
    expect(links.states()).toEqual([]);
    links.attach(stateWithClip().state);
    links.sync(false);
    await settle();
    id = 'p2';
    links.sync(true);
    await settle();
    expect(link.asked).toEqual(['follow p1 false', 'follow null false', 'follow p2 true']);
    links.dispose();
  });

  it('draws clips of the link in the version shown, and takes only a newer state', async () => {
    const { state, id } = stateWithClip();
    const link = port({ states: [folder(1, 1)], fail: false });
    const links = new StyleLinks(() => 'p1', link.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    await settle();
    link.emit(folder(2, 2));
    await until(() => styleOf(state, id) === V2);
    // An older state after a newer one changes nothing, and neither does the same one again.
    link.emit(folder(1, 1));
    await settle();
    expect(styleOf(state, id)).toBe(V2);
    expect(links.states()[0]!.revision).toBe(2);
    link.emit(folder(2, 2));
    await settle();
    expect(styleOf(state, id)).toBe(V2);
    expect(links.states()[0]!.revision).toBe(2);
    links.dispose();
  });

  it('ignores a state of a link the project does not have', async () => {
    const { state, id } = stateWithClip();
    addDraftPacks(PACKS);
    const link = port({ states: [], fail: false });
    const links = new StyleLinks(() => 'p1', link.value);
    links.attach(state);
    links.sync(false);
    await settle();
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    link.emit(folder(5, 2));
    await settle();
    expect(links.states()).toEqual([]);
    expect(styleOf(state, id)).toBe(V1);
    links.dispose();
  });

  it('holds a state that comes before the state exists, and applies it when the state is attached', async () => {
    const { state, id } = stateWithClip();
    state.edit({ op: 'setLook', clips: [id], styleId: 'builtin:combo.arc' });
    const link = port({ states: [folder(1, 2)], fail: false });
    const links = new StyleLinks(() => 'p1', link.value);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    links.attach(state);
    await settle();
    expect(styleOf(state, id)).toBe('builtin:combo.arc');
    links.dispose();
  });

  it('tries again when a state is sent again after the drafts could not be got', async () => {
    const { state, id } = stateWithClip();
    const answer = { states: [folder(1, 2)], fail: true };
    const link = port(answer);
    const links = new StyleLinks(() => 'p1', link.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    state.edit({ op: 'setLook', clips: [id], styleId: 'builtin:combo.arc' });
    answer.fail = false;
    state.rewrite((project) => project);
    // The same state, sent again, is applied now that the drafts come.
    link.emit(folder(1, 2));
    await settle();
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    await until(() => styleOf(state, id) === V2);
    links.dispose();
  });

  it('puts right at once a project change that brings an earlier version back', async () => {
    const { state, id } = stateWithClip();
    const link = port({ states: [folder(1, 2)], fail: false });
    const links = new StyleLinks(() => 'p1', link.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    await until(() => styleOf(state, id) === V2);
    expect(state.undoLabel).toBe('Style of Combo');
    links.dispose();
  });

  it('leaves the project when disposed, unless another page took over', async () => {
    const { state } = stateWithClip();
    const first = port({ states: [], fail: false });
    const one = new StyleLinks(() => 'p1', first.value);
    one.attach(state);
    one.sync(false);
    const second = port({ states: [], fail: false });
    const two = new StyleLinks(() => 'p2', second.value);
    two.sync(false);
    one.dispose();
    await until(() => first.asked.length >= 1 && second.asked.length >= 1);
    // The first page was no longer the owner: it did not tell the main process to leave.
    expect(first.asked).toEqual(['follow p1 false']);
    two.dispose();
    await until(() => second.asked.length === 2);
    expect(second.asked).toEqual(['follow p2 false', 'follow null false']);
  });

  it('carries the links to the project saved as another, and forgets them when another is opened', async () => {
    const { state } = stateWithClip();
    const link = port({ states: [folder(1, 1)], fail: false });
    let id: string | null = null;
    const links = new StyleLinks(() => id, link.value);
    links.attach(state);
    links.sync(false);
    id = 'p1';
    links.sync(true);
    id = 'p2';
    links.sync(true);
    await until(() => link.asked.length === 3);
    expect(link.asked).toEqual(['follow null false', 'follow p1 true', 'follow p2 true']);
    id = 'p3';
    links.sync(false);
    await until(() => link.asked.length === 4);
    expect(link.asked.at(-1)).toBe('follow p3 false');
    links.dispose();
  });
});

describe('another project put in the state of the one the links are of', () => {
  it('is not touched by what was made for the project before, and its next edit is not either', async () => {
    const { state, id } = stateWithClip();
    addDraftPacks(PACKS);
    const answer = { states: [folder(1, 2)], fail: false };
    const link = port(answer);
    let project: string | null = 'p1';
    const links = new StyleLinks(() => project, link.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    await until(() => styleOf(state, id) === V2);
    // Another version of the project is opened in place: the state is reset with a project that
    // has a clip in the first version of the same folder's style, and the page has not yet said
    // which project it is.
    const other = stateWithClip();
    other.state.edit({ op: 'setLook', clips: [other.id], styleId: V1 });
    state.reset(other.state.committed);
    expect(styleOf(state, other.id)).toBe(V1);
    // The next edit is not rewritten with what the project before had (that would be written to
    // the file of the one that was opened).
    state.edit({
      op: 'setLook',
      clips: [other.id],
      styleId: V1,
      option: { key: 'size', value: 11 },
    });
    await settle();
    expect(styleOf(state, other.id)).toBe(V1);
    // The page says which project it is now, and the links of it (none) are those that count.
    project = 'p2';
    answer.states = [];
    links.sync(false);
    await until(() => links.states().length === 0);
    await settle();
    expect(styleOf(state, other.id)).toBe(V1);
    links.dispose();
  });

  it('is told apart for a project that is the same fitted to the play again', async () => {
    const { state, id } = stateWithClip();
    addDraftPacks(PACKS);
    const link = port({ states: [folder(1, 2)], fail: false });
    const links = new StyleLinks(() => 'p1', link.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    await until(() => styleOf(state, id) === V2);
    state.reset(state.committed, true);
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    await until(() => styleOf(state, id) === V2);
    links.dispose();
  });

  it('is not given the links of a state that was attached before', async () => {
    const first = stateWithClip();
    const second = stateWithClip();
    addDraftPacks(PACKS);
    const link = port({ states: [folder(1, 2)], fail: false });
    const links = new StyleLinks(() => 'p1', link.value);
    links.attach(first.state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    second.state.edit({ op: 'setLook', clips: [second.id], styleId: V1 });
    links.attach(second.state);
    await settle();
    expect(links.states()).toEqual([]);
    expect(styleOf(second.state, second.id)).toBe(V1);
    links.dispose();
  });
});

describe('a project the main process does not answer for', () => {
  it('asks again at the next chance, and tells the person after the second failure', async () => {
    const { state } = stateWithClip();
    const answer = { states: [folder(1, 2)], fail: false, failFollow: true };
    const link = port(answer);
    const told: string[] = [];
    const links = new StyleLinks(
      () => 'p1',
      link.value,
      (message) => told.push(message),
    );
    links.attach(state);
    links.sync(false);
    await until(() => link.asked.length === 1);
    await settle();
    expect(told).toEqual([]);
    links.sync(false);
    await until(() => told.length === 1);
    expect(link.asked).toHaveLength(2);
    // Said once; the third try that works shows the links.
    answer.failFollow = false;
    links.sync(false);
    await until(() => links.states().length === 1);
    expect(told).toHaveLength(1);
    links.dispose();
  });
});

describe('a link made for a project that was left', () => {
  it('knows the project it was made in, and stops a link it does not follow', async () => {
    const { state } = stateWithClip();
    const link = port({ states: [], fail: false });
    let project: string | null = 'p1';
    const links = new StyleLinks(() => project, link.value);
    links.attach(state);
    links.sync(false);
    await settle();
    const mark = links.here();
    expect(links.isHere(mark)).toBe(true);
    // The first write of the project gives it an id: it is the same project.
    project = 'p1-written';
    links.sync(true);
    expect(links.isHere(mark)).toBe(true);
    // Another project is opened.
    project = 'p2';
    links.sync(false);
    expect(links.isHere(mark)).toBe(false);
    await links.discard(LINK);
    expect(link.stopped).toEqual([LINK]);
    links.dispose();
  });

  it('is not here once the page was left', async () => {
    const { state } = stateWithClip();
    const link = port({ states: [], fail: false });
    const links = new StyleLinks(() => 'p1', link.value);
    links.attach(state);
    const mark = links.here();
    links.dispose();
    expect(links.isHere(mark)).toBe(false);
  });
});

describe('the options a folder carries to', () => {
  const isDraft = (id: string): boolean => id.startsWith('draft-');
  it('carries from the style a folder was made from and from drafts of the same style only', () => {
    expect(carriesTo('builtin:combo.arc', V2, 'builtin:combo.arc', isDraft)).toBe(true);
    expect(carriesTo(V1, V2, null, isDraft)).toBe(true);
    // A clip in an installed pack of the same name, or in another style, is not carried.
    expect(carriesTo('mine:combo.mine', V2, null, isDraft)).toBe(false);
    expect(carriesTo('builtin:combo.arc', V2, null, isDraft)).toBe(false);
    expect(carriesTo('draft-3333333333333333:combo.other', V2, null, isDraft)).toBe(false);
  });
});
