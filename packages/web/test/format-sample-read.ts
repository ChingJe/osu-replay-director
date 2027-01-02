// What the tests of the stored samples (`packages/core/test/fixtures`) share to read them.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { BUILTIN_STYLES, builtinSceneLooks } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, withClipSkins } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import { openProject } from '../src/project/project.ts';
import { projectOf } from '../src/project/project-of.ts';
import { withoutStoredFailStyle } from '../../../test-support/stored-failure.ts';
import { PLAYER_DIM } from './project-fixtures.ts';

// The fixtures are read from outside the types: a clip's fields are what a test looks at by name.
// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
export type Json = Record<string, any>;

export const sampleText = (folder: string, name: string): string =>
  readFileSync(
    fileURLToPath(new URL(`../../core/test/fixtures/${folder}/${name}`, import.meta.url)),
    'utf-8',
  );

export const sampleJson = (folder: string, name: string): Json =>
  JSON.parse(sampleText(folder, name)) as Json;

/** The stored `project` as the studio opens it for the play `facts`. */
export function openSample(project: unknown, facts: PlayFacts) {
  const opened = openProject(builtinSceneLooks(), project);
  return { opened, ...projectOf(opened, DEFAULT_TIMELINE_RULES, facts, PLAYER_DIM) };
}

const clipsOfSample = (timeline: Json): Json[] =>
  [...timeline.video, ...timeline.audio].flatMap((track: Json) => track.clips as Json[]);

/**
 * The stored project opens with its time line kept, without a notice, and is saved as it was, but
 * for the style and theme a failure effect no longer has.
 */
export function expectOpensAsStored(stored: Json, facts: PlayFacts): void {
  const { opened, project, origin, notes } = openSample(stored, facts);
  expect(opened.kept).not.toBeNull();
  expect(opened.notice).toBeNull();
  expect({ origin, notes }).toEqual({ origin: 'kept', notes: [] });
  const kept = withoutStoredFailStyle(stored);
  // The same keys in the same order, the same values: not a key more or less, except the skin the
  // clips that had none are given as the time line is read (it is not written back unless an
  // edit makes a step: reading never rewrites a file).
  const filled = withClipSkins(kept.timeline, BUILTIN_STYLES);
  expect(JSON.stringify(project)).toBe(JSON.stringify({ ...kept, timeline: filled }));
  const strip = (clip: Json): Json => {
    const { look: _look, skinId: _skin, ignoreBeatmapSkin: _ignore, ...rest } = clip;
    return rest;
  };
  const before = clipsOfSample(kept.timeline);
  const after = clipsOfSample(filled);
  expect(after.map((clip) => clip.id)).toEqual(before.map((clip) => clip.id));
  // Nothing but the skin values differs, and a clip that had them keeps them.
  for (const [index, clip] of after.entries()) {
    const was = before[index]!;
    if (clip.kind === 'playfield' || !['element', 'fail', 'gameplayAudio'].includes(clip.kind)) {
      expect(clip).toEqual(was);
    } else {
      expect(strip(clip)).toEqual(strip(was));
      for (const key of ['look', 'skinId', 'ignoreBeatmapSkin']) {
        if (key in was) expect(clip[key]).toEqual(was[key]);
      }
    }
  }
}
