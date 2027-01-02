/**
 * Exporting the playback on screen: the player's export button and Ctrl+E open the export dialog
 * on what the player shows (the studio's project as it stands, open or not, and the HUD as shown).
 */

import { messageNaming } from '@ord/core';
import { PerPlay, clipsOfPlay } from '@ord/core/edit';
import type { OtherPlay } from '@ord/core/edit';
import { openProjectExport } from '../export-ui/export-host.ts';
import { exportSourceOf } from '../export/export-source.ts';
import { previewJobOnline } from '../export/play-online.ts';
import type { JobOnline, PreviewJob } from '../export/play-online.ts';
import type { WidgetFeed } from '../playback/widget-sources.ts';
import type { OtherPlayLoaded } from '../studio/control/other-play.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';
import { describeError } from '../messages.ts';
import { youtubeFilesOf } from '../thumbnail/youtube-files.ts';
import { showToast } from '../ui/toast.ts';
import type { PlayContext } from './playback-types.ts';

/** Several sentences may be read. */
const LACKS_TOAST_MS = 8000;

/** What the website tells a job of every play, asked for at once (`previewJobOnline`). */
async function toldOfPlays(
  others: readonly OtherPlayLoaded[],
  feed: Readonly<WidgetFeed> | null,
  asked: PreviewJob,
): Promise<PerPlay<JobOnline> | 'loading' | 'closed'> {
  let waits = false;
  const waiting = (): void => {
    if (!waits) asked.waiting();
    waits = true;
  };
  const feeds = new PerPlay(
    feed,
    others.map(({ play, session }) => [play, session.widgetFeed] as const),
  );
  const asks = feeds.map((own, play) =>
    previewJobOnline(own, { ...asked, waiting, timeline: clipsOfPlay(asked.timeline, play) }),
  );
  const [first, ...rest] = await Promise.all(asks.all());
  const told: [OtherPlay, JobOnline][] = [];
  if (first === 'closed' || rest.includes('closed')) return 'closed';
  if (first === 'loading') return first;
  for (const [index, each] of rest.entries()) {
    if (typeof each === 'string') return each;
    told.push([others[index]!.play, each]);
  }
  return new PerPlay(first!, told);
}

function lacksOf(
  told: PerPlay<JobOnline>,
  firstPlayer: string | null | undefined,
  others: readonly OtherPlayLoaded[],
): string[] {
  if (others.length === 0) return [...told.first.lacks];
  return told.entries().flatMap(([play, { lacks }]) => {
    const other = others.find((each) => each.play === play);
    return lacks.map((lack) => messageNaming(play, lack, other?.player ?? firstPlayer));
  });
}

/** One press of export, on any playback of the player. */
export type ExportPress = object;

/**
 * Where an export asked of a playback that is being mounted again goes, with the version it was
 * asked of and the press it was asked by.
 */
export interface LaterExport {
  pressed(): ExportPress;
  ask(lineage: object | undefined, press: ExportPress): void;
}

/**
 * The export asked while the playback was being mounted again (another skin, a layout preset): the
 * dialog opens once a playback of the same version has loaded. Only the last press is kept: not one
 * pressed again since or made before a load that failed, and not while another dialog is open.
 */
export class ExportOnLoad implements LaterExport {
  private asked: { readonly lineage: object | undefined } | null = null;
  private last: ExportPress | null = null;
  private run: (() => void) | null = null;
  private disposed = false;
  private readonly lineage: () => object | undefined;
  private readonly dialogOpen: () => boolean;

  constructor(lineage: () => object | undefined, dialogOpen: () => boolean) {
    this.lineage = lineage;
    this.dialogOpen = dialogOpen;
  }

  pressed(): ExportPress {
    this.last = {};
    return this.last;
  }

  ask(lineage: object | undefined, press: ExportPress): void {
    if (this.disposed || press !== this.last) return;
    this.asked = { lineage };
    if (this.run !== null) this.loaded(this.run);
  }

  /** A playback has loaded, whose export `run` opens. */
  loaded(run: () => void): void {
    this.run = run;
    const { asked } = this;
    this.asked = null;
    if (asked !== null && asked.lineage === this.lineage() && !this.dialogOpen()) run();
  }

  /** The playback whose export `run` opens was let go of. */
  unloaded(run: () => void): void {
    if (this.run === run) this.run = null;
  }

  failed(): void {
    this.asked = null;
    this.last = null;
  }

  dispose(): void {
    this.disposed = true;
    this.asked = null;
    this.last = null;
    this.run = null;
  }
}

/** The function that opens the export dialog on the playback of `ctx`. */
export function exportVideoOf(ctx: PlayContext, later: LaterExport): () => Promise<void> {
  const { options, project, controller } = ctx;
  let exporting = false;
  /** Opens the export dialog on what the player shows (the playback pauses meanwhile). */
  return async function exportVideo(): Promise<void> {
    if (exporting) return;
    const press = later.pressed();
    if (ctx.loaded === null) {
      later.ask(project.state?.lineage, press);
      return;
    }
    // A time line that keeps nothing of this play makes no video.
    const problem = ctx.loaded.studio.exportProblem();
    if (problem !== null) {
      showToast(problem, 'error');
      return;
    }
    exporting = true;
    const release = ctx.skins.hold();
    controller.pause();
    // The playback the export was asked of: one left while waiting makes no job, and one mounted
    // again asks it of the next (`ExportOnLoad`).
    const asked = {
      loaded: ctx.loaded,
      session: controller.current?.session,
      whose: project.state?.lineage,
    };
    const open = () =>
      !ctx.disposed &&
      ctx.loaded === asked.loaded &&
      controller.current?.session === asked.session &&
      project.state?.lineage === asked.whose;
    const askLaterIfMountedAgain = (): void => {
      const mountedAgain = ctx.disposed || ctx.loaded !== asked.loaded;
      if (mountedAgain && project.state?.lineage === asked.whose) later.ask(asked.whose, press);
    };
    try {
      // First: a skin that is gone is replaced in the project.
      const without = await ctx.skins.beforeExport();
      if (without === null) return;
      // The studio stays open to edits while the website is waited for: none of them is in the job.
      const pressed = project.state!.committed;
      const told = await toldOfPlays(asked.loaded.others ?? [], asked.session?.widgetFeed ?? null, {
        waiting: () => showToast('Preparing online data…'),
        open,
        timeline: pressed.timeline,
        cardPlaces: () => ctx.loaded?.studio.cardPlaces(),
      });
      if (told === 'closed') {
        askLaterIfMountedAgain();
        return;
      }
      if (told === 'loading') {
        showToast(
          'The values of this play are still being worked out: export again in a moment.',
          'warning',
        );
        return;
      }
      const { first } = told;
      const lacks = lacksOf(told, options.replay?.playerName, asked.loaded.others ?? []);
      if (lacks.length > 0) {
        showToast(lacks.join(' '), 'warning', { durationMs: LACKS_TOAST_MS, inPage: true });
      }
      await openProjectExport({
        source: await exportSourceOf(options, ctx.loaded?.playedAt ?? Date.now(), pressed.auto),
        online: first.online,
        local: first.local,
        unsetScoresFrom: first.unsetScoresFrom,
        drawsPlace: first.drawsPlace,
        others: (asked.loaded.others ?? []).map(({ play, source }) => {
          const { online, local, unsetScoresFrom } = told.of(play);
          return { play, source, online, local, unsetScoresFrom };
        }),
        prefs: { ...loadPrefs(), volume: ctx.volume },
        onPrefsChange: options.onPrefsChange,
        project: pressed,
        state: project.state!,
        without,
        youtubeFiles: youtubeFilesOf({
          design: () => pressed.thumbnail,
          save: (draw) => ctx.skins.saveThumbnail(draw, pressed.thumbnail),
          templates: () => pressed.youtube,
          projectData: (query) => asked.loaded.studio.thumbnailHost.projectData(query),
          retry: () => asked.loaded.studio.thumbnailHost.retry(),
        }),
        openMixer: () => ctx.loaded?.studio.showMixer(),
        stillOpen: () => {
          if (open()) return true;
          askLaterIfMountedAgain();
          return false;
        },
      });
    } catch (error) {
      console.error(error);
      showToast(describeError(error), 'error');
    } finally {
      release();
      exporting = false;
    }
  };
}
