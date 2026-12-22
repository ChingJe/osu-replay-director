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
import type { ImportEnd } from '../../assets/import-jobs.ts';
import { importItems, initialChoice } from '../../assets/import-model.ts';
import { copyIntoLibrary } from '../media/media-links.ts';
import { LaterEdit } from '../../project/later-edit.ts';
import { putInProject, putInProjectLater } from '../../project/media-list.ts';
import { placeFiles } from '../library/place-file.ts';
import { showNotPlacedNotice, showPlacedNotice } from '../library/place-notice.ts';
import { droppedBox, LANDSCAPE } from './drop-box.ts';
import { showLibraryCard } from './library-card.ts';
import { placeholderBlocks } from './drop-placeholders.ts';
import type { FilePlan } from './drop-stand-ins.ts';
import { previewTimelineDrop, STAND_IN_MS } from './drop-preview.ts';
import type { DropWhere } from './file-drops.ts';
import type { PendingPlacements } from './pending-placements.ts';

/** How many files one drop takes (what `media.dropFiles` accepts). */
const MAX_DROPPED_FILES = 64;

/** What dropped files need of the studio. */
export interface DroppedFilesHost {
  readonly state: StudioState;
  readonly pending: PendingPlacements;
  /** How media files are brought in now (the settings' Media category). */
  prefs(): MediaPrefs;
  /** What `placeMedia` takes from the rules and the settings. */
  params(): ProjectMediaParams;
  /** The playhead, video ms. */
  playhead(): number;
  toast(message: string, kind?: ToastKind): void;
  /** The settings' ffmpeg row. */
  openSettings(): void;
  /** Zooms the timeline to show the whole video (that of the studio open now). */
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
 * import has ended. Files that failed or were cancelled leave nothing behind. Where the files go
 * (the playhead and the scene of the monitor too) is what it was when they were dropped. Nothing is
 * placed once the screen was left, or another version than the one of `work` was opened (the user
 * is told).
 */
export function placingOf(
  host: DroppedFilesHost,
  where: Extract<DropWhere, { kind: 'timeline' | 'monitor' }>,
  inspections: readonly MediaInspection[],
  items: readonly MediaImportItem[],
  work: LaterEdit = new LaterEdit(host.state),
): Placing {
  const { state } = work;
  const byToken = new Map(inspections.map((inspection) => [inspection.token, inspection]));
  const files = items.flatMap((item) => {
    const inspection = byToken.get(item.token);
    return inspection === undefined ? [] : [{ inspection, item }];
  });
  const playhead = host.playhead();
  // On the monitor a sound is only imported.
  const goesOnScreen = (inspection: MediaInspection): boolean =>
    where.kind === 'timeline' || inspection.kind !== 'audio';
  const shown = files.filter(({ inspection }) => goesOnScreen(inspection));
  const blocks = new Map<string, ReturnType<typeof placeholderBlocks>[number]>();
  if (where.kind === 'timeline') {
    const found = placeholderBlocks(
      host.state,
      host.params(),
      plansOf(host, shown),
      where.track,
      where.at,
    );
    for (const [index, { item }] of shown.entries()) blocks.set(item.token, found[index] ?? []);
  }
  // A file steps down and to the right by its place among the files dropped, held or placed.
  const stagger = new Map(shown.map(({ item }, index) => [item.token, index]));
  const boxes = new Map(
    shown.map(({ item, inspection }) => [
      item.token,
      where.kind === 'monitor'
        ? droppedBox(where.point, inspection.shown ?? LANDSCAPE, stagger.get(item.token)!)
        : null,
    ]),
  );
  const ended = new Map<string, AssetInfo | null>();
  /** The jobs of the files that arrived: their places are held until the clips are there. */
  const arrivedJobs: string[] = [];
  const settle = async (): Promise<void> => {
    const toast = (message: string, kind?: ToastKind): void => host.toast(message, kind);
    const arrived = files.flatMap(({ inspection, item }) => {
      const asset = ended.get(item.token);
      return asset === null || asset === undefined ? [] : [{ inspection, item, asset }];
    });
    if (arrived.length === 0) return;
    const ready = await work.ready();
    if (ready === 'other') showNotPlacedNotice(arrived.map(({ inspection }) => inspection.name));
    if (ready !== 'here') return;
    // The files that are only imported (sounds dropped on the monitor) go in the project's list.
    for (const { asset, inspection } of arrived.filter(
      (entry) => !goesOnScreen(entry.inspection),
    )) {
      work.own(() => putInProject(state, asset, toast));
      toast(`${inspection.name} was added to the library.`, 'success');
    }
    const placed = arrived.filter(({ inspection }) => goesOnScreen(inspection));
    if (placed.length === 0) return;
    const result = await placeFiles(
      state,
      placed.map(({ asset }) => asset.sha256),
      {
        work,
        playhead,
        drop: where.kind === 'timeline' ? { track: where.track, at: where.at } : null,
        params: host.params(),
        pictureMs: host.prefs().pictureSeconds * 1000,
        ...(where.kind === 'monitor'
          ? {
              arrangement: 'each' as const,
              boxOf: (shape: { width: number; height: number } | null, index: number) =>
                droppedBox(
                  where.point,
                  shape ?? LANDSCAPE,
                  stagger.get(placed[index]!.item.token) ?? index,
                ),
            }
          : {}),
      },
    );
    if (state.closed) return;
    if (!result.ok) {
      if (work.status === 'other') {
        showNotPlacedNotice(placed.map(({ inspection }) => inspection.name));
        return;
      }
      // The files arrived: they are in the library and in the project's list, if not on the timeline.
      for (const { asset } of placed) putInProject(state, asset, toast);
      toast(result.problem, 'error');
      return;
    }
    const words = placed.map(({ inspection, item }) => howWord(inspection, item));
    const how = [...new Set(words)].join(' and ');
    // Linked files can be copied into the library afterwards; copied ones only have Undo.
    const linked = placed.filter((_, index) => words[index] === 'linked');
    let copying = false;
    const copy =
      linked.length === 0
        ? undefined
        : () => {
            // Pressed again, it would start every copy a second time.
            if (copying) return;
            copying = true;
            for (const { asset } of linked) {
              void copyIntoLibrary(
                { toast: (message, kind) => host.toast(message, kind) },
                asset.sha256,
                asset.name,
              );
            }
          };
    // The step the placing made: Undo takes it back only while it is the last one.
    const made = result.step;
    showPlacedNotice(
      result.name,
      result.notes,
      EDIT_LIMITS.audioTracks,
      result.longerTo,
      () => host.fit(),
      {
        how: how === '' ? [] : [how],
        ...(copy === undefined ? {} : { copy }),
        undo: () => {
          if (state.undoStep === made) state.undo();
          else toast('That step is not the last one any more, so Undo leaves it.', 'info');
        },
      },
    );
  };
  return {
    started: (inspection, jobId) => {
      if (work.status !== 'here') return;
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
      const { jobId } = end.job;
      ended.set(token, end.asset);
      if (end.asset === null) host.pending.remove(jobId);
      else {
        rememberAsset(end.asset);
        arrivedJobs.push(jobId);
      }
      if (ended.size !== files.length) return;
      settle()
        .catch((error: unknown) => {
          if (!state.closed) host.toast(describeError(error), 'error');
        })
        .finally(() => {
          for (const job of arrivedJobs) host.pending.remove(job);
        });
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
  const work = new LaterEdit(host.state);
  try {
    // The main process looks at 64 files at most in one drop: the rest are left, and the user is told.
    const taken = files.slice(0, MAX_DROPPED_FILES);
    if (taken.length < files.length) {
      host.toast(
        `Only the first ${MAX_DROPPED_FILES} files were taken; ${files.length - taken.length} more were left out.`,
        'warning',
      );
    }
    let inspections = await dropMediaFiles(taken, judgePrefsOf(host.prefs()));
    if (inspections.length === 0) {
      // None of them is a file of this computer (made by a page, dragged out of a browser).
      host.toast('Those are not files on this computer, so they cannot be imported.', 'warning');
      return;
    }
    const media = inspections.filter(isMedia);
    const rest = inspections.filter((inspection) => !isMedia(inspection));
    if (media.length === 0) {
      reportNotMedia(host, rest);
      return;
    }
    const lone = media.length === 1 && rest.length === 0 ? media[0]! : null;
    let items: MediaImportItem[] | null;
    if (
      !host.prefs().askOnDrop &&
      lone !== null &&
      lone.outcome === 'ready' &&
      lone.sounds.length <= 1
    ) {
      // Ready to use: no panel, with the settings' defaults (unless the user asked to be asked).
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
    // What an import tells that ends after the screen was left is not for the screen that follows.
    const addHost = {
      prefs: () => host.prefs(),
      toast: (message: string, kind?: ToastKind) => {
        if (!host.state.closed) host.toast(message, kind);
      },
      openSettings: () => host.openSettings(),
      addToProject: (asset: AssetInfo) =>
        putInProjectLater(work, asset, (message, kind) => host.toast(message, kind)),
    };
    await startImports(
      addHost,
      inspections,
      items,
      where.kind === 'timeline' || where.kind === 'monitor'
        ? placingOf(host, where, inspections, items, work)
        : null,
    );
    reportNotMedia(host, rest);
  } catch (error) {
    host.toast(describeError(error), 'error');
  }
}

/**
 * Tells of the files that are not a picture, video or sound: those that belong in the library get
 * a card that opens it, those that could not be looked at (a folder, a network share, a file that
 * cannot be read) say why, and the others are skipped with a note.
 */
function reportNotMedia(host: DroppedFilesHost, rest: readonly MediaInspection[]): void {
  if (host.state.closed) return;
  const library = rest.filter((inspection) => inspection.kind === 'library');
  if (library.length > 0) showLibraryCard(library, (tokens) => host.openLibrary(tokens));
  // A file the main process did not look at has no token, and its refusal is the real reason.
  const refused = rest.filter(
    (inspection) => inspection.token === '' && inspection.refusal !== null,
  );
  for (const inspection of refused) {
    host.toast(`${inspection.name}: ${inspection.refusal}`, 'error');
  }
  const others = rest.filter(
    (inspection) => inspection.kind !== 'library' && !refused.includes(inspection),
  );
  if (others.length === 0) return;
  const names = others.map((inspection) => inspection.name).join(', ');
  host.toast(`${names}: not a picture, video or sound · skipped.`, 'info');
}
