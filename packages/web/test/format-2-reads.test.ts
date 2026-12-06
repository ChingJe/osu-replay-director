/**
 * What the application reads from the format 2 sample project (`packages/core/test/fixtures/format-2`)
 * once it is opened the way the studio opens a project: the values the clips are drawn, heard and
 * grouped by, read through the functions the application reads them with and not by indexing the
 * file. A load that read one of these fields differently while writing it back unchanged would
 * pass the byte comparison of `format-2-sample.test.ts`; it fails here. The sample is never made
 * again after the release that first writes format 2 (see the README next to it).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import {
  DEFAULT_TIMELINE_RULES,
  audioSchedule,
  elementClipsOf,
  numberAt,
  primaryPlayfieldLook,
  vec2At,
} from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { loadLookOf, openProject, projectOf } from '../src/project/project.ts';
import { PLAYER_DIM } from './project-fixtures.ts';
import { SAMPLE_FACTS } from './format-sample.ts';

const file = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../core/test/fixtures/format-2/project.json', import.meta.url)),
    'utf-8',
  ),
) as { project: unknown };

const opened = openProject(builtinSceneLooks(), file.project);
const { project } = projectOf(opened, DEFAULT_TIMELINE_RULES, SAMPLE_FACTS, PLAYER_DIM);
const timeline: EditTimeline = project.timeline;

/** The gain of `db` decibels. */
const gain = (db: number): number => 10 ** (db / 20);

describe('what the application reads from the format 2 sample project', () => {
  it('draws the pp counter where, how large and how turned it says, and fades it by its keys', () => {
    const pp = elementClipsOf(timeline).find((clip) => clip.type === 'pp')!;
    expect(pp.anchor).toBe('right');
    expect(pp.transform.rect).toMatchObject({ width: 360 });
    expect(vec2At(pp.transform.position, 0)).toEqual([40, -20]);
    expect(numberAt(pp.transform.scale, 0)).toBe(1.25);
    expect(numberAt(pp.transform.rotation, 0)).toBe(4);
    // Two keys, 0.6 at 2 s and 1 at 12 s: held beyond them, on the line between them.
    expect(numberAt(pp.transform.opacity, 0)).toBeCloseTo(0.6, 6);
    expect(numberAt(pp.transform.opacity, 2000)).toBeCloseTo(0.6, 6);
    expect(numberAt(pp.transform.opacity, 7000)).toBeCloseTo(0.8, 6);
    expect(numberAt(pp.transform.opacity, 12_000)).toBe(1);
    expect(numberAt(pp.transform.opacity, 20_000)).toBe(1);
    expect(pp.options).toMatchObject({ showFc: false });
    expect(pp.theme.accent).toBe('#ff7a59');
  });

  it('applies the failure effect the file names to the play that failed', () => {
    const fail = timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'fail');
    expect(fail).toMatchObject({ style: 'freeze' });
    expect(
      timeline.video.flatMap((track) => track.clips).filter((c) => c.kind === 'fail'),
    ).toHaveLength(1);
  });

  it('loads and draws the play with the skin and the cursor the playfield clip names', () => {
    const expected = {
      skinId: 'imported:Sample Skin',
      cursorSize: 1.5,
      automaticCursorSize: false,
      hideHit300: false,
    };
    expect(primaryPlayfieldLook(timeline)).toMatchObject(expected);
    // What the play is loaded with (the seed of the stored time line) is the same look.
    expect(loadLookOf(opened)).toMatchObject(expected);
  });

  it('shows the words of the caption clips', () => {
    const captions = elementClipsOf(timeline).filter((clip) => clip.type === 'text');
    expect(captions.map((clip) => clip.options.text)).toEqual([
      'First made-up caption',
      'Second made-up caption',
    ]);
  });

  it('keeps the two caption tracks in one folder, in order', () => {
    const group = timeline.groups.find((entry) => entry.name === 'Captions')!;
    expect(group).toMatchObject({ kind: 'video', collapsed: false });
    const members = timeline.video.filter((track) => track.group === group.id);
    expect(members.map((track) => track.clips.map((clip) => clip.id))).toEqual([
      ['text-1'],
      ['text-2-1'],
    ]);
    // The tracks of a group are adjacent.
    const places = members.map((track) => timeline.video.indexOf(track));
    expect(places[1]).toBe(places[0]! + 1);
    // The folders that every new project has are still there.
    expect(timeline.groups.map((entry) => entry.name)).toEqual(['Skin HUD', 'Widgets', 'Captions']);
  });

  it('plays the game sound at the levels the clips set, and lowers the first by its gain and volume line', () => {
    const schedule = audioSchedule(timeline, SAMPLE_FACTS, {
      preview: false,
      solo: new Set(),
      range: null,
      offline: new Set(),
      frameMs: 1000 / 60,
    });
    const play = schedule.gameplay.find((item) => item.clipId === 'gameplay-audio-1')!;
    expect(play.stems.music.constant).toBeCloseTo(gain(-4), 6);
    expect(play.stems.hitsounds.constant).toBeCloseTo(gain(2.5), 6);
    expect(play.stems.effects.constant).toBe(1);
    expect(play.ignoreBeatmapHitsounds).toBe(true);
    // The clip's gain (-1.5 dB) and its volume line, one point at -9 dB held throughout: one constant
    // (the curves left are the clip's fades).
    expect(play.level.constant).toBeCloseTo(gain(-10.5), 6);
    const fail = schedule.gameplay.find((item) => item.clipId === 'fail-audio')!;
    expect(fail.stems.effects.constant).toBeCloseTo(gain(-6), 6);
    expect(fail.stems.music.constant).toBeCloseTo(gain(-4), 6);
    expect(fail.level.constant).toBe(1);
  });
});
