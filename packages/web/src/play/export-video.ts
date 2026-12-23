/**
 * Exporting the playback on screen: the player's export button and Ctrl+E open the export dialog
 * on what the player shows (the studio's project as it stands, open or not, and the HUD as shown).
 */

import { cardClipsOf } from '@ord/core/edit';
import { openProjectExport } from '../export-ui/export-host.ts';
import { exportSourceOf } from '../export/export-source.ts';
import { previewOnline } from '../export/job-online.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';
import { describeError } from '../messages.ts';
import { askThrough } from '../playback/online-play.ts';
import { projectBoardQueries } from '../playback/project-boards.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { scenePlayOf } from '../scenes/build-scene-data.ts';
import { youtubeFilesOf } from '../thumbnail/youtube-files.ts';
import { showToast } from '../ui/toast.ts';
import type { PlayContext } from './playback-types.ts';

/** The function that opens the export dialog on the playback of `ctx`. */
export function exportVideoOf(ctx: PlayContext): () => Promise<void> {
  const { options, project, controller } = ctx;
  let exporting = false;
  /** Opens the export dialog on what the player shows (the playback pauses meanwhile). */
  return async function exportVideo(): Promise<void> {
    if (exporting) return;
    // A time line that keeps nothing of this play makes no video.
    const problem = ctx.loaded?.studio.exportProblem() ?? null;
    if (problem !== null) {
      showToast(problem, 'error');
      return;
    }
    exporting = true;
    const release = ctx.skins.hold();
    controller.pause();
    // The playback the export was asked of: one left or replaced while waiting makes no job.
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
    try {
      // A card whose look draws no place on this play asks for no board: what the cards draw is
      // worked out from the play's data, inside the same wait as the rest of the online data.
      const feed = asked.session?.widgetFeed ?? null;
      const hasCards = cardClipsOf(project.state!.committed.timeline).length > 0;
      // The video's own boards: the thumbnail is no part of a job, and reads its own.
      const boardsNow = () =>
        projectBoardQueries(
          project.state!.committed.timeline,
          null,
          currentStyles(),
          ctx.loaded?.studio.cardPlaces(),
        );
      // What the website told the preview, pictures and all, before a job is made of it.
      const online = await previewOnline(
        askThrough(window.ord!),
        asked.session?.widgetFeed ?? null,
        project.state!.committed.timeline,
        {
          waiting: () => showToast('Preparing online data…'),
          open,
          boards: boardsNow,
          retryFailed: true,
          ...(feed !== null && hasCards ? { judge: () => feed.judgeCards() } : {}),
          play: () => {
            const sources = asked.session?.widgetSources;
            return sources == null ? null : scenePlayOf(sources);
          },
        },
      );
      if (online === 'closed') return;
      if (online === 'loading') {
        showToast(
          'The osu! website’s data of this play is still loading: export again in a moment.',
          'warning',
        );
        return;
      }
      const without = await ctx.skins.beforeExport();
      if (without === null) return;
      await openProjectExport({
        source: await exportSourceOf(
          options,
          ctx.loaded?.playedAt ?? Date.now(),
          project.state!.committed.auto,
        ),
        online,
        // Read with the boards just above, so that the job carries what the preview lists.
        local: asked.session?.widgetFeed?.exportedLocal(boardsNow()) ?? null,
        drawsPlace: ctx.loaded?.studio.cardPlaces(),
        prefs: { ...loadPrefs(), volume: ctx.volume },
        onPrefsChange: options.onPrefsChange,
        state: project.state!,
        without,
        youtubeFiles: youtubeFilesOf({
          design: () => project.state!.committed.thumbnail,
          save: (draw) => ctx.skins.saveThumbnail(draw),
          templates: () => project.state!.committed.youtube,
          projectData: (query) => asked.loaded!.studio.thumbnailHost.projectData(query),
          retry: () => asked.loaded!.studio.thumbnailHost.retry(),
        }),
        openMixer: () => ctx.loaded?.studio.showMixer(),
        stillOpen: () => open() && asked.loaded !== null,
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
