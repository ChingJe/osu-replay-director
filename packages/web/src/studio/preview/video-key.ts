import type { Prefs } from '../../prefs/prefs.ts';

/** What of the export's video settings the picture is made for (a change of any of these makes it again; the frame rate is not one, the preview has its own). */
export function videoKey(video: Prefs['export']['video']): string {
  return JSON.stringify([video.width, video.height, video.motionBlur]);
}
