/**
 * What is done with files let go on the studio (`FileDrops` says where): the main process
 * inspects them; a single file that is ready is imported and placed at once, anything else (a
 * file to convert, several files, a file the application cannot read) goes through the import
 * panel, which says where the files are going. Placed files keep a place on the timeline or the
 * monitor while they import, and become clips and elements, in one step of the history, when they
 * have arrived.
 */

import type { AssetInfo, MediaImportItem, MediaInspection } from '@ord/core';
import { EDIT_LIMITS, soundPicks } from '@ord/core/edit';
import type { ProjectMediaParams } from '@ord/core/edit';
import type { VideoScene } from '@ord/core';
import { describeError } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import { dropMediaFiles, call } from '../../ipc.ts';
import { judgePrefsOf } from '../../prefs/media-prefs.ts';
import type { MediaPrefs } from '../../prefs/media-prefs.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { rememberAsset } from '../../assets/asset-catalogue.ts';
import { openImportPanel } from '../media/import/import-panel.ts';
import type { Destination } from '../media/import/import-panel.ts';
import { startImports } from '../media/import/add-files.ts';
import type { Placing } from '../media/import/add-files.ts';
import type { ImportEnd } from '../media/import/import-jobs.ts';
import { importItems, initialChoice } from '../media/import/import-model.ts';
import { putInProject } from '../media/media-list.ts';
import { placeFiles } from '../place-file.ts';
import { showPlacedNotice } from '../place-notice.ts';
import { droppedBox, LANDSCAPE } from './drop-box.ts';
import { showLibraryCard } from './library-card.ts';
import { placeholderBlocks } from './drop-placeholders.ts';
import type { FilePlan } from './drop-placeholders.ts';
import { previewTimelineDrop, STAND_IN_MS } from './drop-preview.ts';
import type { DropWhere } from './file-drops.ts';
import type { PendingPlacements } from './pending-placements.ts';

/** What dropped files need of the studio. */
export interface DroppedFilesHost {
  readonly state: StudioState;
  readonly pending: PendingPlacements;
  /** How media files are brought in now (the settings' Media category). */
  prefs(): MediaPrefs;
  /** What `placeMedia` takes from the rules and the settings. */
  params(): ProjectMediaParams;
  /** The scene the monitor shows. */
  scene(): VideoScene;
  /** The playhead, video ms. */
  playhead(): number;
  toast(message: string, kind?: ToastKind): void;
  /** The settings' ffmpeg row. */
  openSettings(): void;
  /** Keeps how fast this computer converted, for the next estimate. */
  convertSpeed(pixelsPerSecond: number): void;
  /** Zooms the timeline to show the whole video. */
  fit(): void;
  /** Leaves the studio for the library, which imports the files `tokens` name. */
  openLibrary(tokens: readonly string[]): void;
}

/** Whether a file is a picture, video or sound (what the application imports), whatever came of looking at it. */
function isMedia(inspection: MediaInspection): boolean {
  return inspection.kind === 'video' || inspection.kind === 'audio' || inspection.kind === 'image';
}

/** What the panel says of where the files go. */
function destinationOf(
  host: DroppedFilesHost,
  where: DropWhere,
  inspections: readonly MediaInspection[],
): Destination {
  if (where.kind === 'timeline') {
    const kinds = inspections
      .filter(isMedia)
      .map((inspection) =>
        inspection.kind === 'audio'
          ? ('sound' as const)
          : inspection.kind === 'image'
            ? ('picture' as const)
            : ('video' as const),
      );
    const preview = previewTimelineDrop({
      state: host.state,
      params: host.params(),
      scene: host.scene(),
      kinds,
      pointed: where.track,
      at: where.at,
    });
    return { text: `Dropped on the timeline. ${preview.text}.`, after: 'place' };
  }
  if (where.kind === 'monitor') {
    return {
      text: 'Dropped on the monitor: each picture or video is added as an on-screen element at the drop position; sounds are only imported.',
      after: 'add',
    };
  }
  return {
    text:
      where.kind === 'media'
        ? 'Dropped on the Media tab: the files are only added to the library. Nothing is placed.'
        : 'Dropped on the studio: the files are only added to the library. Nothing is placed.',
    after: null,
  };
}

/** What the file of `inspection` is brought in as, for the notice: "linked", "converted" or "copied". */
function howWord(inspection: MediaInspection, item: MediaImportItem): string {
  if (inspection.outcome === 'convert') return 'converted';
  return item.store === 'link' ? 'linked' : 'copied';
}

/** The plans the places held on the timeline are worked out from. */
function plansOf(
  host: DroppedFilesHost,
  files: readonly { inspection: MediaInspection; item: MediaImportItem }[],
): FilePlan[] {
  const pictureMs = host.prefs().pictureSeconds * 1000;
  return files.map(({ inspection, item }) => ({
    sound: inspection.kind === 'audio',
    durationMs: inspection.kind === 'image' ? pictureMs : (inspection.durationMs ?? STAND_IN_MS),
    soundTracks:
      inspection.kind === 'audio'
        ? 1
        : inspection.kind === 'video'
          ? soundPicks(item.sounds).length
          : 0,
  }));
}

/**
 * Holds a place for each file while it imports, and places the files that arrived once every
 * import has ended. Files that failed or were cancelled leave nothing behind.
 */
function placingOf(
  host: DroppedFilesHost,
  where: Extract<DropWhere, { kind: 'timeline' | 'monitor' }>,
  inspections: readonly MediaInspection[],
  items: readonly MediaImportItem[],
): Placing {
  const byToken = new Map(inspections.map((inspection) => [inspection.token, inspection]));
  const files = items.flatMap((item) => {
    const inspection = byToken.get(item.token);
    return inspection === undefined ? [] : [{ inspection, item }];
  });
  // On the monitor a sound is only imported.
  const shown = files.filter(
    ({ inspection }) => where.kind === 'timeline' || inspection.kind !== 'audio',
  );
  const blocks = new Map<string, ReturnType<typeof placeholderBlocks>[number]>();
  if (where.kind === 'timeline') {
    const found = placeholderBlocks(
      host.state,
      host.params(),
      host.scene(),
      plansOf(host, shown),
      where.track,
      where.at,
    );
    for (const [index, { item }] of shown.entries()) blocks.set(item.token, found[index] ?? []);
  }
  const boxes = new Map(
    shown.map(({ item, inspection }, index) => [
      item.token,
      where.kind === 'monitor'
        ? droppedBox(where.point, inspection.shown ?? LANDSCAPE, index)
        : null,
    ]),
  );
  const ended = new Map<string, AssetInfo | null>();
  const settle = (): void => {
    const arrived = files.flatMap(({ inspection, item }) => {
      const asset = ended.get(item.token);
      return asset === null || asset === undefined ? [] : [{ inspection, item, asset }];
    });
    // The files that are only imported (sounds dropped on the monitor) go in the project's list.
    const placed = arrived.filter(
      ({ inspection }) => where.kind === 'timeline' || inspection.kind !== 'audio',
    );
    for (const { asset, inspection } of arrived) {
      if (!placed.some((entry) => entry.inspection === inspection)) {
        putInProject(host.state, asset, (message, kind) => host.toast(message, kind));
      }
    }
    if (placed.length === 0) return;
    const { state } = host;
    void placeFiles(
      state,
      placed.map(({ asset }) => asset.sha256),
      {
        scene: host.scene(),
        playhead: host.playhead(),
        drop: where.kind === 'timeline' ? { track: where.track, at: where.at } : null,
        params: host.params(),
        pictureMs: host.prefs().pictureSeconds * 1000,
        ...(where.kind === 'monitor'
          ? {
              arrangement: 'each' as const,
              boxOf: (shape: { width: number; height: number } | null, index: number) =>
                droppedBox(where.point, shape ?? LANDSCAPE, index),
            }
          : {}),
      },
    )
      .then((result) => {
        if (!result.ok) {
          host.toast(result.problem, 'error');
          return;
        }
        const how = placed.length === 1 ? [howWord(placed[0]!.inspection, placed[0]!.item)] : [];
        showPlacedNotice(
          result.name,
          result.notes,
          EDIT_LIMITS.audioTracks,
          result.longerTo,
          () => host.fit(),
          {
            how,
            undo: () => {
              state.undo();
            },
          },
        );
      })
      .catch((error: unknown) => host.toast(describeError(error), 'error'));
  };
  return {
    started: (inspection, jobId) => {
      const held = byToken.get(inspection.token);
      if (held === undefined || !shown.some((entry) => entry.inspection === held)) return;
      const token = inspection.token;
      host.pending.add({
        jobId,
        name: inspection.name,
        blocks: blocks.get(token) ?? [],
        box: boxes.get(token) ?? null,
      });
    },
    ended: (token: string, end: ImportEnd) => {
      host.pending.remove(end.job.jobId);
      ended.set(token, end.asset);
      if (end.asset !== null) rememberAsset(end.asset);
      if (ended.size === files.length) settle();
    },
  };
}

async function ffmpegNow() {
  try {
    return await call('ffmpeg.status', {});
  } catch {
    return null;
  }
}

/** What is done with the files let go: see the module's notes. Never rejects (a failure is told with a toast). */
export async function handleDroppedFiles(
  host: DroppedFilesHost,
  files: readonly File[],
  where: DropWhere,
): Promise<void> {
  try {
    let inspections = await dropMediaFiles(files, judgePrefsOf(host.prefs()));
    if (inspections.length === 0) return;
    const media = inspections.filter(isMedia);
    const rest = inspections.filter((inspection) => !isMedia(inspection));
    if (media.length === 0) {
      reportNotMedia(host, rest);
      return;
    }
    const lone = media.length === 1 && rest.length === 0 ? media[0]! : null;
    let items: MediaImportItem[] | null;
    if (lone !== null && lone.outcome === 'ready' && lone.sounds.length <= 1) {
      // Ready to use: no panel, with the settings' defaults.
      items = importItems([lone], new Map([[lone.token, initialChoice(lone)]]));
    } else {
      items = await openImportPanel(
        inspections,
        {
          ffmpeg: ffmpegNow,
          openSettings: () => host.openSettings(),
          recheck: async (tokens) => {
            const found = await call('ffmpeg.status', {});
            if (!found.found && !found.userChosen) await call('ffmpeg.configure', { token: null });
            inspections = await call('media.inspect', {
              tokens: [...tokens],
              prefs: judgePrefsOf(host.prefs()),
            });
            return inspections;
          },
        },
        destinationOf(host, where, inspections),
      );
    }
    if (items === null || items.length === 0) return;
    const addHost = {
      prefs: () => host.prefs(),
      toast: (message: string, kind?: ToastKind) => host.toast(message, kind),
      openSettings: () => host.openSettings(),
      addToProject: (asset: AssetInfo) =>
        putInProject(host.state, asset, (message, kind) => host.toast(message, kind)),
      convertSpeed: (speed: number) => host.convertSpeed(speed),
    };
    await startImports(
      addHost,
      inspections,
      items,
      where.kind === 'timeline' || where.kind === 'monitor'
        ? placingOf(host, where, inspections, items)
        : null,
    );
    reportNotMedia(host, rest);
  } catch (error) {
    host.toast(describeError(error), 'error');
  }
}

/**
 * Tells of the files that are not a picture, video or sound: those that belong in the library get
 * a card that opens it, the others are skipped with a note.
 */
function reportNotMedia(host: DroppedFilesHost, rest: readonly MediaInspection[]): void {
  const library = rest.filter((inspection) => inspection.kind === 'library');
  if (library.length > 0) showLibraryCard(library, (tokens) => host.openLibrary(tokens));
  const others = rest.filter((inspection) => inspection.kind !== 'library');
  if (others.length === 0) return;
  const names = others.map((inspection) => inspection.name).join(', ');
  host.toast(`${names}: not a picture, video or sound · skipped.`, 'info');
}
