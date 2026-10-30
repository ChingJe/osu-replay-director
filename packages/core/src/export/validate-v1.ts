/**
 * The check of a version 1 export job (`ExportJobV1`), before it is migrated: exactly its
 * fields, each in range, as version 1 always required (see `check-job-parts.ts` for the parts
 * the versions share).
 */

import {
  boolean,
  firstProblem,
  fail,
  hexColour,
  list,
  number,
  object,
  oneOf,
  record,
} from '../field-checks.ts';
import { checkLayoutRect } from '../layout/check-layout.ts';
import { ELEMENT_ID } from '../layout/layout.ts';
import {
  checkAudio,
  checkLibraryId,
  checkOutput,
  checkSource,
  checkVideo,
} from './check-job-parts.ts';
import {
  MAX_SEGMENTS,
  checkFailureFields,
  checkSlotFields,
  checkTransition,
} from './check-timeline.ts';
import { EXPORT_JOB_V1_VERSION } from './job-v1.ts';
import { HUD_CONTINUITY, MIN_SEGMENT_MS } from './program.ts';

/** Most entries of `ExportLookV1.elements`. */
const MAX_ELEMENTS = 64;

function look(value: unknown, path: string): void {
  const fields = object(
    value,
    path,
    ['skinId', 'backgroundDim', 'cursorSize', 'hideHit300', 'elements', 'scenes'],
    ['automaticCursorSize', 'skipIntro', 'ignoreBeatmapHitsounds', 'ignoreBeatmapColours'],
  );
  checkLibraryId(fields.skinId, `${path}.skinId`);
  number(fields.backgroundDim, `${path}.backgroundDim`, 0, 1);
  number(fields.cursorSize, `${path}.cursorSize`, 0.5, 2);
  if (Object.hasOwn(fields, 'automaticCursorSize')) {
    boolean(fields.automaticCursorSize, `${path}.automaticCursorSize`);
  }
  boolean(fields.hideHit300, `${path}.hideHit300`);
  if (Object.hasOwn(fields, 'skipIntro')) boolean(fields.skipIntro, `${path}.skipIntro`);
  for (const key of ['ignoreBeatmapHitsounds', 'ignoreBeatmapColours'] as const) {
    if (Object.hasOwn(fields, key)) boolean(fields[key], `${path}.${key}`);
  }
  const elements = record(
    fields.elements,
    `${path}.elements`,
    MAX_ELEMENTS,
    ELEMENT_ID,
    'element ids',
  );
  for (const [id, placement] of Object.entries(elements)) {
    const at = `${path}.elements.${id}`;
    const entry = object(placement, at, ['visible'], ['rect']);
    boolean(entry.visible, `${at}.visible`);
    if (Object.hasOwn(entry, 'rect')) checkLayoutRect(entry.rect, `${at}.rect`);
  }
  const scenes = object(fields.scenes, `${path}.scenes`, ['accent', 'align']);
  hexColour(scenes.accent, `${path}.scenes.accent`);
  oneOf(scenes.align, `${path}.scenes.align`, ['center', 'left']);
}

function slot(value: unknown, path: string): void {
  checkSlotFields(object(value, path, ['enabled', 'durationMs']), path);
}

function program(value: unknown, path: string): void {
  const fields = object(value, path, ['segments', 'hudContinuity', 'intro', 'outro', 'failure']);
  const segments = list(fields.segments, `${path}.segments`, MAX_SEGMENTS);
  let previousEnd = Number.NEGATIVE_INFINITY;
  segments.forEach((segment: unknown, index) => {
    const at = `${path}.segments[${index}]`;
    const entry = object(segment, at, ['start', 'end', 'transition']);
    const start = number(entry.start, `${at}.start`, -1e9, 1e9);
    const end = number(entry.end, `${at}.end`, -1e9, 1e9);
    if (end - start < MIN_SEGMENT_MS) fail(at, `at least ${MIN_SEGMENT_MS} ms long`);
    if (start < previousEnd) fail(at, 'after the segment before it');
    previousEnd = end;
    checkTransition(entry.transition, `${at}.transition`);
  });
  oneOf(fields.hudContinuity, `${path}.hudContinuity`, HUD_CONTINUITY);
  const intro = object(fields.intro, `${path}.intro`, ['playerCard', 'beatmapCard', 'music']);
  slot(intro.playerCard, `${path}.intro.playerCard`);
  slot(intro.beatmapCard, `${path}.intro.beatmapCard`);
  oneOf(intro.music, `${path}.intro.music`, ['preview', 'none']);
  const outro = object(fields.outro, `${path}.outro`, ['results', 'music']);
  slot(outro.results, `${path}.outro.results`);
  oneOf(outro.music, `${path}.outro.music`, ['continue', 'none']);
  const failure = object(fields.failure, `${path}.failure`, [
    'style',
    'effectMs',
    'showCard',
    'cardMs',
    'continueToOutro',
  ]);
  checkFailureFields(failure, `${path}.failure`);
}

/**
 * Null when `value` is a valid version 1 job; otherwise what is wrong with the first bad field,
 * starting with its path (as `checkExportJob`).
 */
export function checkExportJobV1(value: unknown): string | null {
  return firstProblem(() => {
    const fields = object(value, 'job', [
      'version',
      'source',
      'look',
      'program',
      'video',
      'audio',
      'output',
    ]);
    if (fields.version !== EXPORT_JOB_V1_VERSION)
      fail('job.version', String(EXPORT_JOB_V1_VERSION));
    checkSource(fields.source, 'source', false);
    look(fields.look, 'look');
    program(fields.program, 'program');
    checkVideo(fields.video, 'video');
    checkAudio(fields.audio, 'audio');
    checkOutput(fields.output, 'output');
  });
}
