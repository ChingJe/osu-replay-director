/** The clip menu's first item, "Select Clips That Show the Player": led by a rule, no icon. */
import { describe, expect, it, vi } from 'vitest';
import type { StudioProject } from '../src/project/project.ts';
import { clipMenu } from '../src/studio/timeline/menus.ts';
import { newState, newTimeline, withElement } from './project-fixtures.ts';

vi.mock('../src/ipc.ts', () => ({ call: vi.fn() }));

const host = (state: ReturnType<typeof newState>) => ({
  state,
  split: () => {},
  rename: () => {},
  fileOf: () => null,
  revealMedia: () => {},
  prepare: () => null,
  rulerMenu: () => [],
});

describe('the clip menu', () => {
  it('leads with the player selection, with no icon and a rule under it', () => {
    const { timeline, id } = withElement(newTimeline(), 'playerInfo');
    const state = newState({ timeline, inOut: { in: null, out: null } } as StudioProject);
    const [first, second] = clipMenu(host(state), id);
    expect(first).toMatchObject({
      name: 'select-player',
      label: 'Select Clips That Show the Player',
      icon: null,
      separated: true,
    });
    expect(first!.disabled).toBeUndefined();
    expect(second!.name).toBe('split');
    first!.run({} as MouseEvent);
    // Every clip that shows the player (this one among them), nothing else.
    expect(state.selected.clips).toContain(id);
    expect(state.selected.clips.length).toBeGreaterThan(1);
  });

  it('keeps the rule when no clip shows the player, and says why', () => {
    const made = withElement(newTimeline(), 'video', 'a'.repeat(64));
    const { id } = made;
    // Only the video and the play are left: no card or element shows the player.
    const timeline = {
      ...made.timeline,
      video: made.timeline.video.map((track) => ({
        ...track,
        clips: track.clips.filter(
          (clip) => clip.id === id || (clip.kind !== 'scene' && clip.kind !== 'element'),
        ),
      })),
    };
    const state = newState({ timeline, inOut: { in: null, out: null } } as StudioProject);
    expect(clipMenu(host(state), id)[0]).toMatchObject({
      name: 'select-player',
      separated: true,
      disabled: true,
      tip: 'No clip of the time line shows the player',
    });
  });
});
