/**
 * The check every export job passes before it is queued: from the page (`export.enqueue`), from
 * a job file on the command line, and when the queue is read back after a restart. A job is
 * accepted only with exactly the fields of `ExportJob`, each in range; nothing is filled in or
 * clamped, so a job that is accepted renders exactly as written. A job is resolved: its layout
 * and scenes name only styles this version has, with valid option values.
 */

import { boolean, fail, firstProblem, number, object } from '../field-checks.ts';
import { checkAssetRefs } from '../layout/assets.ts';
import { checkVideoLayout } from '../layout/check-layout.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { checkSceneTemplate } from '../scenes/check-template.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import { checkOptionValues } from '../styles/option-schema.ts';
import { checkComponentTheme } from '../theme/theme.ts';
import {
  checkAudio,
  checkLibraryId,
  checkOutput,
  checkSource,
  checkVideo,
} from './check-job-parts.ts';
import { checkTimeline } from './check-timeline.ts';
import { EXPORT_JOB_VERSION } from './job.ts';

function checkGameplayLook(value: unknown, path: string): void {
  const fields = object(value, path, [
    'backgroundDim',
    'cursorSize',
    'automaticCursorSize',
    'hideHit300',
    'skipIntro',
    'ignoreBeatmapHitsounds',
    'ignoreBeatmapColours',
  ]);
  number(fields.backgroundDim, `${path}.backgroundDim`, 0, 1);
  number(fields.cursorSize, `${path}.cursorSize`, 0.5, 2);
  for (const key of [
    'automaticCursorSize',
    'hideHit300',
    'skipIntro',
    'ignoreBeatmapHitsounds',
    'ignoreBeatmapColours',
  ] as const) {
    boolean(fields[key], `${path}.${key}`);
  }
}

function checkScenes(value: unknown, path: string): void {
  const scenes = object(value, path, SCENE_KINDS);
  for (const kind of SCENE_KINDS) {
    const at = `${path}.${kind}`;
    const scene = object(scenes[kind], at, ['styleId', 'options', 'template']);
    const style = typeof scene.styleId === 'string' ? BUILTIN_STYLES.get(scene.styleId) : undefined;
    if (style?.type !== kind) fail(`${at}.styleId`, `a style of the ${kind} scene`);
    checkOptionValues(style.options, scene.options, `${at}.options`);
    checkSceneTemplate(scene.template, `${at}.template`);
    if ((scene.template as { kind: unknown }).kind !== kind) {
      fail(`${at}.template.kind`, kind);
    }
  }
}

function checkLook(value: unknown, path: string): Set<string> {
  const fields = object(value, path, ['skinId', 'gameplay', 'layout', 'theme', 'scenes', 'assets']);
  checkLibraryId(fields.skinId, `${path}.skinId`);
  checkGameplayLook(fields.gameplay, `${path}.gameplay`);
  checkVideoLayout(fields.layout, `${path}.layout`, BUILTIN_STYLES);
  checkComponentTheme(fields.theme, `${path}.theme`);
  checkScenes(fields.scenes, `${path}.scenes`);
  checkAssetRefs(fields.assets, `${path}.assets`);
  const { elements } = fields.layout as { elements: { id: string }[] };
  return new Set(elements.map((element) => element.id));
}

/**
 * Null when `value` is a valid `ExportJob`; otherwise what is wrong with the first bad field,
 * in English, starting with its path (for example `video.fps must be one of 30, 60, 120, 240`),
 * for the command line and the log. The main process also requires `output.folder` to be an
 * absolute path of its platform, which this platform-neutral check cannot tell.
 */
export function checkExportJob(value: unknown): string | null {
  return firstProblem(() => {
    const fields = object(value, 'job', [
      'version',
      'source',
      'look',
      'timeline',
      'video',
      'audio',
      'output',
    ]);
    if (fields.version !== EXPORT_JOB_VERSION) fail('job.version', String(EXPORT_JOB_VERSION));
    checkSource(fields.source, 'source');
    const elementIds = checkLook(fields.look, 'look');
    checkTimeline(fields.timeline, 'timeline', elementIds);
    checkVideo(fields.video, 'video');
    checkAudio(fields.audio, 'audio');
    checkOutput(fields.output, 'output');
  });
}
