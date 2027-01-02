// The skin of the mod icons through a layout preset: saved by name, laid with the skin of this
// library that has the name, and text badges where the library has none.
import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip, VideoTrack } from '../src/edit/edit-timeline.ts';
import { applyLayoutPresetTracks } from '../src/edit/preset-tracks-apply.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { withSkinIds } from '../src/edit/preset-tracks-skins.ts';
import { PROJECT_TRACKS, projectOf } from './project-fixtures.ts';

const mine = (timeline: EditTimeline): ElementClip =>
  (timeline.video.find((track) => track.id === 'pp') as VideoTrack).clips[0] as ElementClip;

describe('mod icons through the tracks of a layout preset', () => {
  /** A project whose pp clip has the skin `imported:Mine`, saved as a layout preset's tracks. */
  function saved() {
    const timeline = projectOf(PROJECT_TRACKS);
    mine(timeline).skinId = 'imported:Mine';
    return layoutPresetTracksOf(timeline, 20, (id) => (id === 'imported:Mine' ? 'Mine' : null));
  }

  it('lays the skin of this library that has the saved name', () => {
    const target = projectOf(PROJECT_TRACKS);
    const given = withSkinIds(
      saved(),
      (name) => (name === 'Mine' ? 'stable:mine (copy)' : null),
      'horizontal',
    );
    const applied = applyLayoutPresetTracks(target, given.tracks, { appears: {} });
    expect(mine(applied.timeline).skinId).toBe('stable:mine (copy)');
    expect(given.missing).toEqual([]);
  });

  it('leaves the clip with text badges when the library has no skin of that name', () => {
    const target = projectOf(PROJECT_TRACKS);
    mine(target).skinId = 'imported:Other';
    const given = withSkinIds(saved(), () => null, 'horizontal');
    const applied = applyLayoutPresetTracks(target, given.tracks, { appears: {} });
    expect(Object.hasOwn(mine(applied.timeline), 'skinId')).toBe(false);
    expect(given.missing).toEqual(['Mine']);
  });

  it('takes the choice of the saved clip: a layout preset with none gives text badges', () => {
    const target = projectOf(PROJECT_TRACKS);
    mine(target).skinId = 'imported:Other';
    const plain = layoutPresetTracksOf(projectOf(PROJECT_TRACKS), 20);
    const applied = applyLayoutPresetTracks(target, plain, { appears: {} });
    expect(Object.hasOwn(mine(applied.timeline), 'skinId')).toBe(false);
  });

  it('does not change the saved tracks of a project that chose no skin', () => {
    const none = layoutPresetTracksOf(projectOf(PROJECT_TRACKS), 20);
    expect(JSON.stringify(none)).not.toMatch(/skinName|skinId/);
    const same = withSkinIds(none, () => null, 'horizontal');
    expect(JSON.stringify(same.tracks)).toBe(JSON.stringify(none));
    expect(same.missing).toEqual([]);
  });
});
