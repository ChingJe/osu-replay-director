// The follower of the style folders: which states it takes, which it ignores, and what it asks
// of the main process as the project changes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { until } from '../../../test-support/timing.ts';
import { validateStylePack } from '@ord/core';
import type { InstalledStylePack, StyleFolderState } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { StyleLinks } from '../src/project/style-links.ts';
import type { StyleLinksPort } from '../src/project/style-links.ts';
import { addDraftPacks, setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { carriesTo } from '../src/project/style-folder-target.ts';
import { StudioState } from '../src/project/studio-state.ts';
import { FACTS, SKIN_LOOK, STYLE_CONTEXT, newTimeline, withElement } from './project-fixtures.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { builtinSceneLooks } from '@ord/core';

const LINK = 'a'.repeat(32);
const V1 = 'draft-1111111111111111:combo.mine';
const V2 = 'draft-2222222222222222:combo.mine';

function pack(id: string, sha: string): InstalledStylePack {
  const checked = validateStylePack(
    {
      format: 'osu-replay-director/style',
      formatVersion: 1,
      id,
      type: 'combo',
      name: 'Mine',
      version: '1.0.0',
      author: 'example',
      license: 'CC0-1.0',
      box: { width: 200, height: 100, resize: 'scale' },
      place: { x: 24, y: 960 },
      root: [{ type: 'rect', id: 'fill', width: 200, height: 100, fill: '#ffffff' }],
    },
    ['style.json'],
  );
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
  return { sha256: sha.repeat(64), manifest: checked.pack.manifest, needs: checked.pack.needs };
}

const PACKS = [pack(V1, '1'), pack(V2, '2')];

function folder(revision: number, shown: number): StyleFolderState {
  return {
    link: LINK,
    name: 'my-combo',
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
  };
}

/** A port that records what it was asked and answers from `answer`. */
function port(answer: { states: StyleFolderState[]; fail: boolean }) {
  const asked: string[] = [];
  let send: ((state: StyleFolderState) => void) | null = null;
  const value: StyleLinksPort = {
    follow: async (project, carry) => {
      asked.push(`follow ${String(project)} ${String(carry)}`);
      return answer.states;
    },
    drafts: async () => {
      if (answer.fail) throw new Error('no drafts');
      return PACKS;
    },
    show: async () => folder(9, 1),
    useVersion: async () => ({ status: 'unsaved' }),
    stop: async () => {},
    onChanged: (listener) => {
      send = listener;
      return () => {
        send = null;
      };
    },
  };
  return { value, asked, emit: (state: StyleFolderState) => send?.(state) };
}

function stateWithClip() {
  const made = withElement(newTimeline(), 'combo');
  const project: StudioProject = {
    scenes: builtinSceneLooks(),
    timeline: made.timeline,
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: { styleId: 'builtin:thumbnail.arc', options: {} } as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
  // Edits read the styles the page has now, the drafts of the folders included.
  const state = new StudioState(project, () => ({
    ...STYLE_CONTEXT,
    styles: currentStyles(),
    facts: FACTS,
    frameMs: 1000 / 60,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
  }));
  return { state, id: made.id };
}

const styleOf = (state: StudioState, id: string): string =>
  elementClipsOf(state.committed.timeline).find((clip) => clip.id === id)!.styleId;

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
    await until(() => links.idle && links.states().length === 1);
    expect(link.asked).toEqual(['follow p1 false']);
    // Not a clip of the link, so it is as it was.
    expect(styleOf(state, id)).toBe('builtin:combo.arc');
    links.dispose();
  });

  it('draws clips of the link in the version shown, and takes only a newer state', async () => {
    const { state, id } = stateWithClip();
    const link = port({ states: [folder(1, 1)], fail: false });
    const links = new StyleLinks(() => 'p1', link.value);
    links.attach(state);
    links.sync(false);
    await until(() => links.idle && links.states().length === 1);
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    await until(() => links.idle);
    link.emit(folder(2, 2));
    await until(() => styleOf(state, id) === V2);
    // An older state after a newer one changes nothing, and neither does the same one again.
    link.emit(folder(1, 1));
    await until(() => links.idle);
    expect(styleOf(state, id)).toBe(V2);
    expect(links.states()[0]!.revision).toBe(2);
    link.emit(folder(2, 2));
    await until(() => links.idle);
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
    await until(() => links.idle);
    state.edit({ op: 'setLook', clips: [id], styleId: V1 });
    link.emit(folder(5, 2));
    await until(() => links.idle);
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
    await until(() => links.idle && links.states().length === 1);
    links.attach(state);
    await until(() => links.idle);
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
    await until(() => links.idle && links.states().length === 1);
    state.edit({ op: 'setLook', clips: [id], styleId: 'builtin:combo.arc' });
    answer.fail = false;
    state.rewrite((project) => project);
    // The same state, sent again, is applied now that the drafts come.
    link.emit(folder(1, 2));
    await until(() => links.idle);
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
    await until(() => links.idle && links.states().length === 1);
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
    await until(() => link.asked.length === 3 && links.idle);
    expect(link.asked).toEqual(['follow null false', 'follow p1 true', 'follow p2 true']);
    id = 'p3';
    links.sync(false);
    await until(() => link.asked.length === 4);
    expect(link.asked.at(-1)).toBe('follow p3 false');
    links.dispose();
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
