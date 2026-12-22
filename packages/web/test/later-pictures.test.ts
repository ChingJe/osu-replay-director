/**
 * A picture chosen for a badge or for the thumbnail's avatar, which takes a while: what was
 * changed in the meantime is kept.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { AssetInfo, ThumbnailDesign } from '@ord/core';
import { styledClipsOf } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import { nextTurn } from '../../../test-support/timing.ts';
import { rememberAsset } from '../src/assets/asset-catalogue.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { badgesControl } from '../src/studio/panel/player-lists.ts';
import { dataContent } from '../src/thumbnail/data-panel.ts';
import type { DataPanelConfig } from '../src/thumbnail/data-panel.ts';
import type { FileChooser } from '../src/ui/options-form.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const SHA = 'c'.repeat(64);
const project = () => loadProject('replay:1', builtinSceneLooks(), projectMemory());

/** A file chooser whose choice the test makes. */
function chooser() {
  let choose: (sha256: string) => void = () => {};
  const picked = new Promise<string>((resolve) => (choose = resolve));
  const files: FileChooser = {
    pick: () => picked,
    name: () => 'mine.png',
    thumbnail: () => document.createElement('span'),
  };
  return { files, choose: () => choose(SHA) };
}
const find = (nodes: readonly HTMLElement[], selector: string): FakeElement => {
  const all = nodes as unknown as FakeElement[];
  const found = all.map((node) => node.querySelector(selector)).find((node) => node !== null);
  if (found === undefined || found === null) throw new Error(`no ${selector}`);
  return found;
};

beforeEach(() => {
  installFakeDom();
  rememberAsset({ sha256: SHA, type: 'png', name: 'mine.png', bytes: 1 } as AssetInfo);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** The first card of the project of `state`, made the player's (which shows badges). */
function playerCardIn(state: StudioState): SceneClip {
  const { timeline } = state.committed;
  const cards = styledClipsOf(timeline).filter((clip) => clip.kind === 'scene');
  const card = {
    ...cards[0]!,
    scene: 'playerCard',
    styleId: 'builtin:playerCard.arc',
    options: {},
  } as SceneClip;
  const video = timeline.video.map((track) => ({
    ...track,
    clips: track.clips.map((clip) => (clip.id === card.id ? card : clip)),
  }));
  state.commit({ timeline: { ...timeline, video } }, 'Card');
  return card;
}

describe('a picture chosen while something else changed', () => {
  it('is added to the badges a clip has by then', async () => {
    const state = newState(project());
    const card = playerCardIn(state);
    const { files, choose } = chooser();
    const ctx = { state, files, sceneData: null } as unknown as PanelContext;
    const { below } = badgesControl(ctx, [card], { write: () => {}, reset: () => {} });
    find([below!], '[data-studio="player-badge-add"]').click();
    state.edit({
      op: 'setPlayer',
      clips: [card.id],
      field: 'badges',
      value: { removed: ['gone'], added: [] },
    });
    choose();
    await nextTurn();
    const now = styledClipsOf(state.committed.timeline).find((clip) => clip.id === card.id)!;
    expect(now.player?.badges?.removed).toEqual(['gone']);
    expect(now.player?.badges?.added.map((badge) => badge.picture.sha256)).toEqual([SHA]);
  });

  it('leaves the country typed for the thumbnail', async () => {
    let player: ThumbnailDesign['player'] = undefined;
    const { files, choose } = chooser();
    const config: DataPanelConfig = {
      sourceLabel: () => null,
      values: () => null,
      fields: () => ({}),
      setField: () => {},
      player: () => player,
      setPlayer: (next) => (player = next),
      sourceValues: () => null,
      files,
      toast: () => {},
      boardRows: () => [],
    };
    const nodes = dataContent(config);
    find(nodes, '[data-asset-pick="avatar"]').click();
    player = { country: 'TW' };
    choose();
    await nextTurn();
    expect(player).toMatchObject({ country: 'TW', avatar: { asset: { sha256: SHA } } });
  });
});
