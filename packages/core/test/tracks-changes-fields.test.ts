// "Modified from <layout preset>" compares the fields applying a layout preset copies (one shared
// list, the skin of the mod icons included) and nothing apply leaves alone, such as the fades.
import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip, VideoTrack } from '../src/edit/edit-timeline.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import type { LayoutPresetElementClip, LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { PRESET_LOOK_FIELDS } from '../src/edit/preset-clip-look.ts';
import { applyLayoutPresetTracks } from '../src/edit/preset-tracks-apply.ts';
import { withSkinIds } from '../src/edit/preset-tracks-skins.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import { tracksChange } from '../src/layout-presets/tracks-changes.ts';
import type { TracksContext } from '../src/layout-presets/tracks-changes.ts';
import { facts } from './edit-fixtures.ts';
import { PROJECT_TRACKS, projectOf } from './project-fixtures.ts';
import { TRACKS_CONTEXT } from './tracks-context.ts';

const SAVED_SKIN = 'imported:Mine';

function tracksOf(change: (timeline: EditTimeline) => void = () => {}): LayoutPresetTracks {
  const timeline = projectOf(PROJECT_TRACKS);
  ((timeline.video.find((t) => t.id === 'pp') as VideoTrack).clips[0] as ElementClip).skinId =
    SAVED_SKIN;
  change(timeline);
  return layoutPresetTracksOf(timeline, 20, (id) => (id === SAVED_SKIN ? 'Mine' : 'Other'));
}

/** The saved pp clip of `tracks`. */
function clipIn(tracks: LayoutPresetTracks): LayoutPresetElementClip {
  const track = tracks.video.find((entry) => 'clips' in entry && entry.id === 'pp')!;
  return (track as { clips: LayoutPresetElementClip[] }).clips[0]!;
}

/** The first switch of `options`, turned the other way: an option its style does not have is not compared. */
function otherOption(options: object): Record<string, boolean> {
  const [key, value] = Object.entries(options).find(([, own]) => typeof own === 'boolean')!;
  return { [key]: value !== true };
}

describe('the comparison of saved element clips', () => {
  it('finds no change in the same tracks', () => {
    expect(tracksChange(tracksOf(), tracksOf(), TRACKS_CONTEXT)).toBeNull();
  });

  it('tells a change of the skin of the mod icons, to another skin and to text badges', () => {
    const was = tracksOf();
    const other = tracksOf((t) => {
      ((t.video.find((x) => x.id === 'pp') as VideoTrack).clips[0] as ElementClip).skinId =
        'imported:Else';
    });
    expect(tracksChange(was, other, TRACKS_CONTEXT)).toBe('1 track changed');
    const none = tracksOf((t) => {
      delete ((t.video.find((x) => x.id === 'pp') as VideoTrack).clips[0] as ElementClip).skinId;
    });
    expect(tracksChange(was, none, TRACKS_CONTEXT)).toBe('1 track changed');
  });

  it('is changed by every field applying a layout preset copies', () => {
    const base = tracksOf();
    expect(PRESET_LOOK_FIELDS).toContain('skin');
    for (const field of PRESET_LOOK_FIELDS) {
      const now = structuredClone(base);
      const clip = clipIn(now) as unknown as Record<string, unknown>;
      // A value no clip has, in the shape of the field's own (the skin is kept by its name).
      const key = field === 'skin' ? 'skinName' : field;
      const value = clip[key];
      clip[key] =
        typeof value === 'string'
          ? `${value}*`
          : typeof value === 'object' && value !== null
            ? { ...value, ...(field === 'options' ? otherOption(value) : { changed: true }) }
            : 'changed';
      expect(tracksChange(base, now, TRACKS_CONTEXT), field).not.toBeNull();
    }
  });

  it('is not changed by what a clip keeps for other versions of its style, and saves none of it', () => {
    const base = tracksOf();
    const kept = tracksOf((t) => {
      const clip = (t.video.find((x) => x.id === 'pp') as VideoTrack).clips[0] as ElementClip;
      clip.options = { ...clip.options, zKeptSize: 80, zKept0: '{"origin":1}' };
    });
    expect(clipIn(kept).options).toEqual(clipIn(base).options);
    const now = structuredClone(base);
    (clipIn(now) as { options: Record<string, unknown> }).options.zKeptSize = 80;
    expect(tracksChange(base, now, TRACKS_CONTEXT)).toBeNull();
  });

  it('is not changed by what applying a layout preset does not copy', () => {
    const base = tracksOf();
    const now = structuredClone(base);
    const clip = clipIn(now);
    clip.fadeInMs += 500;
    clip.fadeOutMs += 500;
    expect(tracksChange(base, now, TRACKS_CONTEXT)).toBeNull();
  });

  it('shows no change for a preset with long fades on a short play, laid and applied', () => {
    const preset = tracksOf();
    clipIn(preset).fadeInMs = 30_000;
    clipIn(preset).fadeOutMs = 30_000;
    const short = facts({ start: 1000, end: 3000 });
    const named = withSkinIds(
      preset,
      (name) => (name === 'Mine' ? SAVED_SKIN : null),
      'horizontal',
    ).tracks;
    const laid = projectOf(named, { facts: short });
    const context = (timeline: EditTimeline): TracksContext => ({
      shape: 'horizontal',
      structure: timelineStructure(timeline),
      frameMs: 20,
    });
    const changeOf = (timeline: EditTimeline) =>
      tracksChange(
        preset,
        layoutPresetTracksOf(timeline, 20, (id) => (id === SAVED_SKIN ? 'Mine' : 'Other')),
        context(timeline),
      );
    expect(changeOf(laid)).toBeNull();
    const applied = applyLayoutPresetTracks(laid, named, { appears: {} }).timeline;
    expect(changeOf(applied)).toBeNull();
  });
});
