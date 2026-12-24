/**
 * Exporting the playback on screen: the player's export button and Ctrl+E open the export dialog
 * on what the player shows (the studio's project as it stands, open or not, and the HUD as shown).
 */

import { openProjectExport } from '../export-ui/export-host.ts';
import { exportSourceOf } from '../export/export-source.ts';
import { previewJobOnline } from '../export/play-online.ts';
import { loadPrefs } from '../prefs/prefs-store.ts';
import { describeError } from '../messages.ts';
import { youtubeFilesOf } from '../thumbnail/youtube-files.ts';
import { showToast } from '../ui/toast.ts';
import type { PlayContext } from './playback-types.ts';

/** Several sentences may be read. */
const LACKS_TOAST_MS = 8000;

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
      // First: a skin that is gone is replaced in the project.
      const without = await ctx.skins.beforeExport();
      if (without === null) return;
      // The studio stays open to edits while the website is waited for: none of them is in the job.
      const pressed = project.state!.committed;
      const told = await previewJobOnline(asked.session?.widgetFeed ?? null, {
        waiting: () => showToast('Preparing online data…'),
        open,
        timeline: pressed.timeline,
        cardPlaces: () => ctx.loaded?.studio.cardPlaces(),
      });
      if (told === 'closed') return;
      if (told === 'loading') {
        showToast(
          'The values of this play are still being worked out: export again in a moment.',
          'warning',
        );
        return;
      }
      if (told.lacks.length > 0) {
        showToast(told.lacks.join(' '), 'warning', { durationMs: LACKS_TOAST_MS, inPage: true });
      }
      await openProjectExport({
        source: await exportSourceOf(options, ctx.loaded?.playedAt ?? Date.now(), pressed.auto),
        online: told.online,
        local: told.local,
        unsetScoresFrom: told.unsetScoresFrom,
        drawsPlace: told.drawsPlace,
        prefs: { ...loadPrefs(), volume: ctx.volume },
        onPrefsChange: options.onPrefsChange,
        project: pressed,
        state: project.state!,
        without,
        youtubeFiles: youtubeFilesOf({
          design: () => pressed.thumbnail,
          save: (draw) => ctx.skins.saveThumbnail(draw, pressed.thumbnail),
          templates: () => pressed.youtube,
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
