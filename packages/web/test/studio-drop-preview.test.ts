/**
 * What the marks of files dragged over the timeline say: the same track and time the drop will
 * use, worked out by placing stand-ins on a copy of the project, which stays as it was.
 */
import { builtinSceneChoices } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { LAYOUT_RECT_LIMITS, REFERENCE_FRAMES } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { droppedBox } from '../src/studio/drop/drop-box.ts';
import {
  carriesFiles,
  draggedKinds,
  kindOfType,
  onlySounds,
} from '../src/studio/drop/drop-kinds.ts';
import { previewTimelineDrop } from '../src/studio/drop/drop-preview.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

function project(): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

const PARAMS = {
  rules: DEFAULT_TIMELINE_RULES,
  cards: builtinSceneChoices(),
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};

function preview(
  state: ReturnType<typeof newState>,
  kinds: Parameters<typeof previewTimelineDrop>[0]['kinds'],
  pointed: string | null,
  at: number,
) {
  return previewTimelineDrop({ state, params: PARAMS, kinds, pointed, at });
}

describe('the mark of files over the timeline', () => {
  it('says the track and the time, and leaves the project as it was', () => {
    const state = newState(project(), FACTS);
    const before = structuredClone(state.committed.timeline);
    const shown = preview(state, ['picture'], null, 41_200);
    expect(shown).toMatchObject({ ok: true, newTrack: true, track: null });
    expect(shown.text).toMatch(/^Place on a new track above V\d+ at 0:41\.20$/);
    expect(state.committed.timeline).toEqual(before);
    expect(state.undoLabel).toBeNull();
  });

  it('puts a file on the track under the pointer when it is free, and says which one', () => {
    const state = newState(project(), FACTS);
    const track = state.committed.timeline.video.find((entry) => entry.id !== 'playfield')!;
    const free = preview(state, ['video'], track.id, 900_000);
    expect(free).toMatchObject({ ok: true, newTrack: false, track: track.id });
    expect(free.text).toMatch(/^Place on V\d+ at 15:00\.00$/);
  });

  it('says why the track under the pointer was not used', () => {
    const state = newState(project(), FACTS);
    const index = state.committed.timeline.video.findIndex((entry) => entry.id === 'playfield');
    const clip = state.committed.timeline.video.find((entry) => entry.id === 'playfield')!
      .clips[0]!;
    const busy = preview(state, ['picture'], 'playfield', clip.start + 20);
    expect(busy.text).toMatch(new RegExp(`^V${index + 1} is busy there → Place on `));
    expect(busy).toMatchObject({ ok: true });
  });

  it('puts a sound on a sound track, also when it is over a picture track', () => {
    const state = newState(project(), FACTS);
    const shown = preview(state, ['sound'], 'playfield', 5000);
    expect(shown.ok).toBe(true);
    expect(shown.text).toMatch(/→ Place on (a new track (below|at) |A\d)/);
  });

  it('says how many files go in a row', () => {
    const state = newState(project(), FACTS);
    const shown = preview(state, ['picture', 'video', 'unknown'], null, 0);
    expect(shown.text).toMatch(/^Place 3 files in a row on .* from 0:00\.00$/);
  });

  it('says why nothing can be placed', () => {
    const state = newState(project(), FACTS);
    expect(preview(state, [], null, 0)).toEqual({ ok: false, text: 'Nothing to place' });
    const late = preview(state, ['picture'], null, 7 * 3_600_000);
    expect(late.ok).toBe(false);
    expect(late.text).toMatch(/6 hours/);
  });
});

describe('what a drag shows before the drop', () => {
  it('takes the media type for the kind of a file, and unknown when it says nothing', () => {
    expect(kindOfType('image/heic')).toBe('picture');
    expect(kindOfType('video/x-matroska')).toBe('video');
    expect(kindOfType('audio/mpeg')).toBe('sound');
    expect(kindOfType('')).toBe('unknown');
    expect(kindOfType('application/octet-stream')).toBe('unknown');
  });

  it('reads the files of a drag and ignores what is not one', () => {
    const items = [
      { kind: 'file', type: 'image/png' },
      { kind: 'string', type: 'text/plain' },
      { kind: 'file', type: '' },
    ];
    const data = { types: ['Files'], items } as unknown as DataTransfer;
    expect(draggedKinds(data)).toEqual(['picture', 'unknown']);
    expect(carriesFiles(data)).toBe(true);
    expect(
      carriesFiles({ types: ['application/x-ord-library-video'] } as unknown as DataTransfer),
    ).toBe(false);
    expect(carriesFiles(null)).toBe(false);
    expect(onlySounds(['sound', 'sound'])).toBe(true);
    expect(onlySounds(['sound', 'video'])).toBe(false);
    expect(onlySounds([])).toBe(false);
  });
});

describe('the box of a dropped picture', () => {
  const frame = REFERENCE_FRAMES.horizontal;

  it('is a third of the longer side, in the proportions of the file, centred on the drop', () => {
    const middle = { x: frame.width / 2, y: frame.height / 2 };
    expect(droppedBox(middle, { width: 4000, height: 3000 }, 0, frame)).toEqual({
      x: 640,
      y: 300,
      width: 640,
      height: 480,
    });
    // A portrait one turns the sides about.
    expect(droppedBox(middle, { width: 1080, height: 1920 }, 0, frame)).toEqual({
      x: 780,
      y: 220,
      width: 360,
      height: 640,
    });
  });

  it('keeps a least side for a picture far wider or taller than the box can follow', () => {
    const middle = { x: 960, y: 540 };
    for (const shape of [
      { width: 4000, height: 1 },
      { width: 8192, height: 6 },
      { width: 1, height: 4000 },
    ]) {
      const box = droppedBox(middle, shape, 0, frame);
      expect(Math.min(box.width, box.height), JSON.stringify(shape)).toBeGreaterThanOrEqual(
        LAYOUT_RECT_LIMITS.size.min,
      );
      expect(Math.max(box.width, box.height)).toBe(640);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(frame.width);
      expect(box.y + box.height).toBeLessThanOrEqual(frame.height);
    }
  });

  it('stays inside the picture and steps down and right for each further file', () => {
    const corner = droppedBox({ x: 0, y: 0 }, { width: 16, height: 9 }, 0, frame);
    expect(corner).toEqual({ x: 0, y: 0, width: 640, height: 360 });
    expect(droppedBox({ x: 960, y: 540 }, { width: 16, height: 9 }, 2, frame)).toEqual({
      x: 736,
      y: 456,
      width: 640,
      height: 360,
    });
    const far = droppedBox({ x: 5000, y: 5000 }, { width: 16, height: 9 }, 0, frame);
    expect(far.x + far.width).toBe(frame.width);
    expect(far.y + far.height).toBe(frame.height);
  });

  it('is within a vertical frame, as large as in a horizontal one', () => {
    const vertical = REFERENCE_FRAMES.vertical;
    expect(droppedBox({ x: 540, y: 960 }, { width: 16, height: 9 }, 0, vertical)).toEqual({
      x: 220,
      y: 780,
      width: 640,
      height: 360,
    });
    expect(droppedBox({ x: 5000, y: 5000 }, { width: 9, height: 16 }, 0, vertical)).toEqual({
      x: 720,
      y: 1280,
      width: 360,
      height: 640,
    });
  });
});
