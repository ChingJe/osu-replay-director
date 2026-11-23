/**
 * The check every export job passes before it is queued: from the page (`export.enqueue`), from
 * a job file on the command line, and when the queue is read back after a restart. A job is
 * accepted only with exactly the fields of `ExportJob`, each in range; nothing is filled in or
 * clamped, so a job that is accepted renders exactly as written. A job is resolved: its element
 * clips and scenes name only styles this version has, with valid option values, and its time line
 * refers only to files the job has.
 *
 * Whether the files exist is not checked: a job with a missing file is valid, and the export
 * draws a placeholder and plays silence for it.
 */

import { checkAssetRefs } from '../asset-refs.ts';
import type { InstalledStylePack } from '../api-style-packs.ts';
import type { AssetRef } from '../asset-refs.ts';
import { checkEditTimeline } from '../edit/check-edit-timeline.ts';
import { timelineEnd } from '../edit/clips.ts';
import type { EditTimeline, ElementClip } from '../edit/edit-timeline.ts';
import { MAX_VIDEO_MS } from '../edit/limits.ts';
import { fail, firstProblem, number, object, text } from '../field-checks.ts';
import { checkExportLoudness } from './loudness.ts';
import { assetReferences } from '../styles/style-assets.ts';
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
import type { StyleRegistry } from '../styles/registry.ts';
import { checkJobStylePacks, jobStyles } from './job-packs.ts';
import type { StyleUsers } from './job-packs.ts';
import { checkExportOnline } from './online.ts';

const MAX_PATH_LENGTH = 32_767;

/**
 * The styles the element clips of `timeline` name, as far as it has them (the time line is
 * checked after the packs: its clips and the scenes may name the packs' styles).
 */
function clipStyles(timeline: unknown): { styleId: string }[] {
  const video = (timeline as { video?: unknown } | null)?.video;
  if (!Array.isArray(video)) return [];
  const found: { styleId: string }[] = [];
  for (const track of video as ({ clips?: unknown } | null)[]) {
    if (!Array.isArray(track?.clips)) continue;
    for (const clip of track.clips as ({ kind?: unknown; styleId?: unknown } | null)[]) {
      if (clip?.kind === 'element' && typeof clip.styleId === 'string') {
        found.push({ styleId: clip.styleId });
      }
    }
  }
  return found;
}

/** What names the styles of the packs a look carries, as far as `fields` and `timeline` have them. */
function styleUsers(fields: Record<string, unknown>, timeline: unknown): StyleUsers {
  const scenes = (fields.scenes ?? {}) as Record<string, { styleId?: unknown } | null>;
  return {
    clips: clipStyles(timeline),
    scenes: Object.fromEntries(
      SCENE_KINDS.map((kind) => [
        kind,
        { styleId: typeof scenes[kind]?.styleId === 'string' ? scenes[kind].styleId : '' },
      ]),
    ) as StyleUsers['scenes'],
  };
}

/** The element clips of a checked time line. */
function elementClips(timeline: EditTimeline): ElementClip[] {
  return timeline.video.flatMap((track) =>
    track.clips.filter((clip): clip is ElementClip => clip.kind === 'element'),
  );
}

/** Throws at the first problem of `look` other than its files, which depend on the time line. */
function checkLook(
  value: unknown,
  path: string,
  timeline: unknown,
): {
  scenes: ExportLook['scenes'];
  assets: AssetRef[];
  packs: InstalledStylePack[];
  styles: StyleRegistry;
} {
  const fields = object(value, path, [
    'skinId',
    'gameplay',
    'stylePacks',
    'theme',
    'scenes',
    'assets',
  ]);
  checkLibraryId(fields.skinId, `${path}.skinId`);
  checkGameplayLook(fields.gameplay, `${path}.gameplay`);
  // The packs are checked first: the clips and the scenes may name their styles.
  const packs = checkJobStylePacks(
    fields.stylePacks,
    `${path}.stylePacks`,
    styleUsers(fields, timeline),
  );
  const styles = jobStyles(packs);
  checkComponentTheme(fields.theme, `${path}.theme`);
  checkJobScenes(fields.scenes, `${path}.scenes`, styles);
  checkAssetRefs(fields.assets, `${path}.assets`);
  return {
    scenes: fields.scenes as ExportLook['scenes'],
    assets: fields.assets as AssetRef[],
    packs,
    styles,
  };
}

/**
 * The files are exactly those the job reads: each file the element clips and the scenes name,
 * of a kind its options take, and each file of the time line's sound clips (of any kind), each
 * once.
 */
function checkAssetList(
  scenes: ExportLook['scenes'],
  assets: readonly AssetRef[],
  timeline: EditTimeline,
  path: string,
  packs: readonly InstalledStylePack[],
): void {
  const { known } = assetReferences({ clips: elementClips(timeline), scenes }, jobStyles(packs));
  const sounds = new Set<string>();
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media') sounds.add(clip.source.asset.sha256);
    }
  }
  const unlisted = new Set([...known.keys(), ...sounds]);
  for (const [index, asset] of assets.entries()) {
    const at = `${path}[${index}]`;
    const accepted = known.get(asset.sha256);
    if (accepted === undefined && !sounds.has(asset.sha256)) {
      fail(at, 'a file a clip, a scene or a sound clip uses');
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
  const range = object(fields.range, `${path}.range`, ['start', 'end']);
  const start = number(range.start, `${path}.range.start`, 0, MAX_VIDEO_MS);
  const end = number(range.end, `${path}.range.end`, 0, MAX_VIDEO_MS);
  if (!(end > start)) fail(`${path}.range.end`, 'after the range start');
  // The range starts on a frame, so that its frames are the video's own frames.
  const frame = (start * fps) / 1000;
  if (Math.abs(frame - Math.round(frame)) > 1e-6) {
    fail(`${path}.range.start`, 'a time on a frame of the video');
  }
  if (!(start < timelineEnd(timeline))) fail(`${path}.range.start`, 'before the end of the video');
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
    const { scenes, assets, packs, styles } = checkLook(fields.look, 'look', fields.timeline);
    checkEditTimeline(fields.timeline, 'timeline', { looks: 'resolved', styles, assets });
    checkAssetList(scenes, assets, fields.timeline as EditTimeline, 'look.assets', packs);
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
