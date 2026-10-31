/**
 * The check every export job passes before it is queued: from the page (`export.enqueue`), from
 * a job file on the command line, and when the queue is read back after a restart. A job is
 * accepted only with exactly the fields of `ExportJob`, each in range; nothing is filled in or
 * clamped, so a job that is accepted renders exactly as written. A job is resolved: its layout
 * and scenes name only styles this version has, with valid option values.
 */

import { fail, firstProblem, object } from '../field-checks.ts';
import { checkAssetRefs } from '../asset-refs.ts';
import type { AssetRef } from '../asset-refs.ts';
import { checkVideoLayout } from '../layout/check-layout.ts';
import type { VideoLayout } from '../layout/layout.ts';
import { assetReferences } from '../layout/layout-assets.ts';
import { checkSceneLooks } from '../scenes/check-template.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import { checkComponentTheme } from '../theme/theme.ts';
import {
  checkAudio,
  checkGameplayLook,
  checkLibraryId,
  checkOutput,
  checkSource,
  checkVideo,
} from './check-job-parts.ts';
import { checkTimeline } from './check-timeline.ts';
import { checkExportOnline } from './online.ts';
import { EXPORT_JOB_VERSION } from './job.ts';

function checkLook(value: unknown, path: string): Set<string> {
  const fields = object(value, path, ['skinId', 'gameplay', 'layout', 'theme', 'scenes', 'assets']);
  checkLibraryId(fields.skinId, `${path}.skinId`);
  checkGameplayLook(fields.gameplay, `${path}.gameplay`);
  checkVideoLayout(fields.layout, `${path}.layout`, BUILTIN_STYLES);
  checkComponentTheme(fields.theme, `${path}.theme`);
  checkSceneLooks(fields.scenes, `${path}.scenes`, BUILTIN_STYLES);
  checkAssetRefs(fields.assets, `${path}.assets`);
  // Exactly the files the elements drawn name (a hidden element's file is not needed), each of
  // a kind its options take: the render window loads them by these entries.
  const { known } = assetReferences(fields.layout as VideoLayout, BUILTIN_STYLES, {
    drawnOnly: true,
  });
  for (const [index, asset] of (fields.assets as AssetRef[]).entries()) {
    const accepted = known.get(asset.sha256);
    if (accepted === undefined) fail(`${path}.assets[${index}]`, 'a file the layout uses');
    if (!accepted.includes(asset.type)) {
      fail(`${path}.assets[${index}].type`, 'a kind of file its option takes');
    }
    known.delete(asset.sha256);
  }
  const [missing] = known.keys();
  if (missing !== undefined) {
    fail(`${path}.assets`, `a list with every file the layout uses (${missing} is missing)`);
  }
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
      'online',
    ]);
    if (fields.version !== EXPORT_JOB_VERSION) fail('job.version', String(EXPORT_JOB_VERSION));
    checkSource(fields.source, 'source');
    const elementIds = checkLook(fields.look, 'look');
    checkTimeline(fields.timeline, 'timeline', elementIds);
    checkVideo(fields.video, 'video');
    checkAudio(fields.audio, 'audio');
    checkOutput(fields.output, 'output');
    if (fields.online !== null) checkExportOnline(fields.online, 'online');
  });
}
