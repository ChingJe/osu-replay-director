/**
 * The check every export job passes before it is queued: from the page (`export.enqueue`), from
 * a job file on the command line, and when the queue is read back after a restart. A job is
 * accepted only with exactly the fields of `ExportJob`, each in range; nothing is filled in or
 * clamped, so a job that is accepted renders exactly as written. A job is resolved: its layout
 * and scenes name only styles this version has, with valid option values, and its time line
 * refers only to elements and files the job has.
 *
 * Whether the files exist is not checked: a job with a missing file is valid, and the export
 * draws a placeholder and plays silence for it.
 */

import { checkAssetRefs } from '../asset-refs.ts';
import type { InstalledStylePack } from '../api-style-packs.ts';
import type { AssetRef } from '../asset-refs.ts';
import { checkEditTimeline } from '../edit/check-edit-timeline.ts';
import { timelineEnd } from '../edit/clips.ts';
import type { EditTimeline } from '../edit/edit-timeline.ts';
import { MAX_VIDEO_MS, RANGE_FADE_LIMITS } from '../edit/limits.ts';
import { fail, firstProblem, number, object, text } from '../field-checks.ts';
import { checkExportLoudness } from './loudness.ts';
import { checkVideoLayout } from '../layout/check-layout.ts';
import type { VideoLayout } from '../layout/layout.ts';
import { assetReferences } from '../layout/layout-assets.ts';
import { checkJobScenes } from '../scenes/check-scene-choices.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { checkComponentTheme } from '../theme/theme.ts';
import {
  MAX_TEMPLATE_LENGTH,
  checkGameplayLook,
  checkLibraryId,
  checkSource,
  checkVideo,
} from './check-job-parts.ts';
import { EXPORT_JOB_VERSION } from './job.ts';
import type { ExportLook } from './job.ts';
import { checkJobStylePacks, jobStyles } from './job-packs.ts';
import type { StyleUsers } from './job-packs.ts';
import { checkExportOnline } from './online.ts';

const MAX_PATH_LENGTH = 32_767;

/**
 * What names the styles of the packs a look carries, as far as `fields` has them (they are
 * checked after the packs: the layout and the scenes may name the packs' styles).
 */
function styleUsers(fields: Record<string, unknown>): StyleUsers {
  const layout = fields.layout as Partial<VideoLayout> | null;
  const scenes = (fields.scenes ?? {}) as Record<string, { styleId?: unknown } | null>;
  return {
    layout: { elements: Array.isArray(layout?.elements) ? layout.elements : [] },
    scenes: Object.fromEntries(
      SCENE_KINDS.map((kind) => [
        kind,
        { styleId: typeof scenes[kind]?.styleId === 'string' ? scenes[kind].styleId : '' },
      ]),
    ) as StyleUsers['scenes'],
  };
}

/** Throws at the first problem of `look` other than its files, which depend on the time line. */
function checkLook(
  value: unknown,
  path: string,
): {
  layout: VideoLayout;
  scenes: ExportLook['scenes'];
  assets: AssetRef[];
  packs: InstalledStylePack[];
} {
  const fields = object(value, path, [
    'skinId',
    'gameplay',
    'layout',
    'stylePacks',
    'theme',
    'scenes',
    'assets',
  ]);
  checkLibraryId(fields.skinId, `${path}.skinId`);
  checkGameplayLook(fields.gameplay, `${path}.gameplay`);
  // The packs are checked first: the layout may name their styles.
  const packs = checkJobStylePacks(fields.stylePacks, `${path}.stylePacks`, styleUsers(fields));
  const styles = jobStyles(packs);
  checkVideoLayout(fields.layout, `${path}.layout`, styles);
  checkComponentTheme(fields.theme, `${path}.theme`);
  checkJobScenes(fields.scenes, `${path}.scenes`, styles);
  checkAssetRefs(fields.assets, `${path}.assets`);
  return {
    layout: fields.layout as VideoLayout,
    scenes: fields.scenes as ExportLook['scenes'],
    assets: fields.assets as AssetRef[],
    packs,
  };
}

/**
 * The files are exactly those the job reads: each file the layout's elements and the scenes name,
 * of a kind its options take, and each file of the time line's sound clips (of any kind), each
 * once.
 */
function checkAssetList(
  layout: VideoLayout,
  scenes: ExportLook['scenes'],
  assets: readonly AssetRef[],
  timeline: EditTimeline,
  path: string,
  packs: readonly InstalledStylePack[],
): void {
  const { known } = assetReferences({ layout, scenes }, jobStyles(packs));
  const sounds = new Set<string>();
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media' && clip.source.kind === 'asset') {
        sounds.add(clip.source.asset.sha256);
      }
    }
  }
  const unlisted = new Set([...known.keys(), ...sounds]);
  for (const [index, asset] of assets.entries()) {
    const at = `${path}[${index}]`;
    const accepted = known.get(asset.sha256);
    if (accepted === undefined && !sounds.has(asset.sha256)) {
      fail(at, 'a file the layout, a scene or a sound clip uses');
    }
    if (accepted !== undefined && !accepted.includes(asset.type)) {
      fail(`${at}.type`, 'a kind of file its option takes');
    }
    unlisted.delete(asset.sha256);
  }
  const [missing] = unlisted;
  if (missing !== undefined) {
    fail(path, `a list with every file the job uses (${missing} is missing)`);
  }
}

/** `output`: where and under which name, and the range of the video to write (`range`). */
function checkOutput(value: unknown, path: string, timeline: EditTimeline, fps: number): void {
  const fields = object(value, path, ['folder', 'fileNameTemplate', 'range']);
  if (fields.folder !== null) text(fields.folder, `${path}.folder`, MAX_PATH_LENGTH);
  text(fields.fileNameTemplate, `${path}.fileNameTemplate`, MAX_TEMPLATE_LENGTH);
  if (fields.range === null) return;
  const range = object(fields.range, `${path}.range`, ['start', 'end', 'fadeMs']);
  const start = number(range.start, `${path}.range.start`, 0, MAX_VIDEO_MS);
  const end = number(range.end, `${path}.range.end`, 0, MAX_VIDEO_MS);
  if (!(end > start)) fail(`${path}.range.end`, 'after the range start');
  // The range starts on a frame, so that its frames are the video's own frames.
  const frame = (start * fps) / 1000;
  if (Math.abs(frame - Math.round(frame)) > 1e-6) {
    fail(`${path}.range.start`, 'a time on a frame of the video');
  }
  if (!(start < timelineEnd(timeline))) fail(`${path}.range.start`, 'before the end of the video');
  // 0 switches the fade off; otherwise it has a length of its own.
  if (range.fadeMs !== 0) {
    number(range.fadeMs, `${path}.range.fadeMs`, RANGE_FADE_LIMITS.min, RANGE_FADE_LIMITS.max);
  }
}

/**
 * Null when `value` is a valid `ExportJob`; otherwise what is wrong with the first bad field,
 * in English, starting with its path (for example `video.fps must be one of 30, 60, 120, 240`),
 * for the command line and the log. The main process also requires `output.folder` to be an
 * absolute path of its platform, which this platform-neutral check cannot tell.
 */
export function checkExportJob(value: unknown): string | null {
  return firstProblem(() => {
    const fields = object(
      value,
      'job',
      ['version', 'source', 'look', 'timeline', 'video', 'output', 'online'],
      ['loudness'],
    );
    if (fields.version !== EXPORT_JOB_VERSION) {
      fail('job.version', String(EXPORT_JOB_VERSION));
    }
    checkSource(fields.source, 'source');
    const { layout, scenes, assets, packs } = checkLook(fields.look, 'look');
    checkEditTimeline(fields.timeline, 'timeline', { layout, assets });
    checkAssetList(layout, scenes, assets, fields.timeline as EditTimeline, 'look.assets', packs);
    checkVideo(fields.video, 'video');
    checkOutput(
      fields.output,
      'output',
      fields.timeline as EditTimeline,
      (fields.video as { fps: number }).fps,
    );
    checkExportOnline(fields.online, 'online');
    if (fields.loudness !== undefined && fields.loudness !== null) {
      checkExportLoudness(fields.loudness, 'loudness');
    }
  });
}
