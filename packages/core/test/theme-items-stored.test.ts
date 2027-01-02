// A theme that was edited item by item is stored whole and unchanged: in a project's time line, in
// a layout preset and in an export job (the shapes are the ones saved since the first release, no
// field or parameter was added), the layout preset keeps and compares it, and applying a layout
// preset replaces what was edited on a clip.
import { describe, expect, it } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type {
  EditTimeline,
  ElementClip,
  SceneClip,
  VideoTrack,
} from '../src/edit/edit-timeline.ts';
import { clipProperties, PROPERTY_OWNERS, thumbnailProperties } from '../src/edit/index.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { applyLayoutPresetTracks } from '../src/edit/preset-tracks-apply.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import type { LayoutPresetElementClip, LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import { firstProblem } from '../src/field-checks.ts';
import { parseExportJob } from '../src/index.ts';
import { checkLayoutPresetTracks } from '../src/layout-presets/check-layout-preset-tracks.ts';
import { tracksChange } from '../src/layout-presets/tracks-changes.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { ARC_THEME, BLOCK_THEME, checkComponentTheme } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import {
  THEME_ITEMS,
  themeItemSamples,
  themeItemValue,
  withThemeItem,
} from '../src/theme/theme-items.ts';
import { newThumbnailDesign } from '../src/edit/thumbnail-edit.ts';
import { CTX } from './edit-ops-fixtures.ts';
import { PROJECT_TRACKS, projectOf } from './project-fixtures.ts';
import { shapeOf } from '../src/edit/frame-shape.ts';

/** `theme` with every item at a value that is not its own, as a person editing item by item leaves it. */
function everyItemEdited(theme: Readonly<ComponentTheme>): ComponentTheme {
  let next = theme as ComponentTheme;
  for (const item of THEME_ITEMS) {
    next = withThemeItem(next, item, themeItemSamples(item, themeItemValue(next, item)).at(-1));
  }
  return next;
}

const roundTrip = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The edits that set each item of the clip `clip`, which has the theme `from`, one after the other. */
function editsFor(clip: string, from: Readonly<ComponentTheme>): TimelineEdit[] {
  let theme = from as ComponentTheme;
  return THEME_ITEMS.map((item) => {
    const value = themeItemSamples(item, themeItemValue(theme, item)).at(-1)!;
    theme = withThemeItem(theme, item, value);
    return { op: 'setThemeItem', clips: [clip], item: item.id, value } as TimelineEdit;
  });
}

function apply(timeline: EditTimeline, edits: readonly TimelineEdit[]): EditTimeline {
  let next = timeline;
  for (const edit of edits) {
    const result = applyEdit(next, edit, CTX);
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    next = result.timeline;
  }
  return next;
}

const ppClip = (timeline: EditTimeline): ElementClip =>
  (timeline.video.find((track) => track.id === 'pp') as VideoTrack).clips[0] as ElementClip;

describe('a theme edited item by item, stored', () => {
  it('is whole and valid, and a project’s time line reads back the same', () => {
    const base = projectOf(PROJECT_TRACKS);
    const clip = ppClip(base);
    const edited = apply(base, editsFor(clip.id, clip.theme));
    const theme = ppClip(edited).theme;
    expect(firstProblem(() => checkComponentTheme(theme, 'theme'))).toBeNull();
    // Every item is at the value the edit gave it, and the theme is that and nothing more.
    expect(theme).toEqual(everyItemEdited(clip.theme));
    for (const item of THEME_ITEMS) {
      expect(themeItemValue(theme, item), item.id).not.toBe(themeItemValue(clip.theme, item));
    }
    const stored = roundTrip(edited);
    expect(stored).toEqual(edited);
    expect(editTimelineProblem(stored, { looks: 'stored', assets: [] })).toBeNull();
    expect(ppClip(stored).theme).toEqual(theme);
  });

  it('is kept in a layout preset as it is, and the preset reads back the same', () => {
    const base = projectOf(PROJECT_TRACKS);
    const edited = apply(base, editsFor(ppClip(base).id, ppClip(base).theme));
    const saved = layoutPresetTracksOf(edited, 20);
    const stored = roundTrip(saved);
    expect(stored).toEqual(saved);
    const track = saved.video.find((entry) => 'clips' in entry && entry.id === 'pp')!;
    const clip = (track as { clips: LayoutPresetElementClip[] }).clips[0]!;
    expect(clip.theme).toEqual(ppClip(edited).theme);
    expect(
      firstProblem(() =>
        checkLayoutPresetTracks(stored, 'tracks', { looks: 'stored', assets: [] }),
      ),
    ).toBeNull();
  });

  it('is kept in an export job, in a card and an element, and reads back the same', () => {
    const job = sampleExportJob();
    const themed = job.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'element' || clip.kind === 'scene');
    expect(themed.length).toBeGreaterThan(2);
    const edits = themed.flatMap((clip) =>
      editsFor(clip.id, (clip as ElementClip | SceneClip).theme),
    );
    const timeline = apply(job.timeline, edits);
    const parsed = parseExportJob(roundTrip({ ...job, timeline }));
    if ('error' in parsed) throw new Error(parsed.error);
    expect(parsed.job.timeline).toEqual(timeline);
    const after = parsed.job.timeline.video.flatMap((track) => track.clips);
    for (const clip of themed) {
      const own = after.find((entry) => entry.id === clip.id) as ElementClip;
      expect(own.theme, clip.id).toEqual(everyItemEdited((clip as ElementClip).theme));
    }
  });
});

describe('a theme in a layout preset', () => {
  /** The saved tracks of the time line, and the context to compare and apply them in. */
  const saved = (timeline: EditTimeline): LayoutPresetTracks => layoutPresetTracksOf(timeline, 20);
  const contextOf = (timeline: EditTimeline) => ({
    structure: timelineStructure(timeline),
    frameMs: 20,
    shape: shapeOf(timeline),
  });

  it('makes a track Modified for a change of any item, not the accent alone', () => {
    const base = projectOf(PROJECT_TRACKS);
    const clip = ppClip(base).id;
    const was = saved(base);
    for (const item of THEME_ITEMS) {
      const value = themeItemSamples(item, themeItemValue(ppClip(base).theme, item))[0];
      const changed = apply(base, [
        { op: 'setThemeItem', clips: [clip], item: item.id, value } as TimelineEdit,
      ]);
      expect(tracksChange(was, saved(changed), contextOf(base)), item.id).not.toBeNull();
    }
    expect(tracksChange(was, saved(base), contextOf(base))).toBeNull();
  });

  it('replaces what was edited on a clip when it is applied, whole, and no edit stays', () => {
    const base = projectOf(PROJECT_TRACKS);
    const clip = ppClip(base).id;
    const preset = saved(apply(base, [{ op: 'setThemeBase', clips: [clip], base: 'block' }]));
    // The project's clip has been edited item by item since.
    const own = apply(base, editsFor(clip, ppClip(base).theme));
    const { timeline: applied } = applyLayoutPresetTracks(own, preset, { appears: {} });
    expect(ppClip(applied).theme).toEqual(BLOCK_THEME);
    // The saved theme and the applied one are not the same object: the clip owns its own.
    expect(applied).not.toBe(own);
    expect(tracksChange(preset, saved(applied), contextOf(applied))).toBeNull();
  });
});

describe('the catalogue of what a person can change', () => {
  it('lists Based on and every item of a theme, for an element and the three cards', () => {
    const ids = ['theme:base', ...THEME_ITEMS.map((item) => `theme:${item.id}`)];
    expect(ids).toHaveLength(35);
    const properties = clipProperties(BUILTIN_STYLES);
    const owners = PROPERTY_OWNERS.filter(
      (owner) => owner.startsWith('element:') || owner.startsWith('scene:'),
    );
    for (const id of ids) {
      const found = properties.filter((property) => property.id === id);
      expect(found, id).toHaveLength(1);
      // Every kind of clip with a style.
      for (const owner of owners) expect(found[0]!.owners, `${id} ${owner}`).toContain(owner);
      expect(found[0]!.owners).not.toContain('background');
      expect(found[0]!.owners).not.toContain('playfield');
      expect(found[0]!.owners).not.toContain('fail');
    }
    expect(properties.some((property) => property.id === 'theme:accent')).toBe(true);
    // The thumbnail has the same.
    const thumb = thumbnailProperties(BUILTIN_STYLES).map((property) => property.id);
    for (const id of ids) expect(thumb, id).toContain(id.replace('theme:', 'thumbnail:theme:'));
  });

  it('sets each of them by the edit the inspector will make, and an edit that is made changes the clip', () => {
    const base = projectOf(PROJECT_TRACKS);
    const clip = ppClip(base);
    const track = base.video.find((entry) => entry.id === 'pp')!;
    for (const property of clipProperties(BUILTIN_STYLES).filter((entry) =>
      entry.id.startsWith('theme:'),
    )) {
      expect(property.applies(clip, BUILTIN_STYLES, 'horizontal'), property.id).toBe(true);
      const samples = property.samples(clip, BUILTIN_STYLES);
      expect(samples.length, property.id).toBeGreaterThan(0);
      for (const sample of samples) {
        const edit = property.edit({ clip, track }, sample);
        const next = apply(base, [edit]);
        expect(JSON.stringify(next), `${property.id} ${String(sample)}`).not.toBe(
          JSON.stringify(base),
        );
      }
    }
  });

  it('writes the thumbnail’s theme through the same functions', () => {
    const design = newThumbnailDesign(ARC_THEME);
    for (const property of thumbnailProperties(BUILTIN_STYLES).filter((entry) =>
      entry.id.startsWith('thumbnail:theme:'),
    )) {
      for (const sample of property.samples(design, BUILTIN_STYLES)) {
        const next = property.edit(design, sample, BUILTIN_STYLES);
        expect(JSON.stringify(next.theme), property.id).not.toBe(JSON.stringify(design.theme));
        expect(firstProblem(() => checkComponentTheme(next.theme, 'theme'))).toBeNull();
        // The design it came from is not changed.
        expect(design.theme).toEqual(ARC_THEME);
      }
    }
  });
});
