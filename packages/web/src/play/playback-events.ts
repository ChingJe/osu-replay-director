/**
 * What the playback screen listens to in the window: the player's keys, anything the user does
 * (which may change the picture), the size of the picture's area, the window being hidden or
 * focused again, and full screen.
 */

import { isRepeatedPlayPause } from '../keys/shortcuts.ts';
import { playerKey } from './controls.ts';
import type { PlayContext } from './playback-types.ts';

/**
 * Starts listening; the listeners end with `ctx.signal`. The function returned stops what that
 * does not end (the size observer and the full screen subscription).
 */
export function listenToWindow(ctx: PlayContext, exportVideo: () => Promise<void>): () => void {
  const { controller, fullScreen } = ctx;
  const listen = { signal: ctx.signal };
  window.addEventListener(
    'keydown',
    (event) => {
      if (isRepeatedPlayPause(event)) return;
      // Ctrl+E exports what the player shows (with Shift it is the studio's: the frame).
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.code === 'KeyE') {
        event.preventDefault();
        if (!event.repeat && !document.querySelector('dialog[open]')) void exportVideo();
        return;
      }
      // Keys typed into a dialog (the export dialog's file name) are not the player's.
      if ((event.target as Element | null)?.closest?.('dialog')) return;
      // An open listbox handles its own keys.
      if ((event.target as Element | null)?.closest?.('.menu')) return;
      const action = playerKey(event);
      if (action === null) return;
      event.preventDefault();
      controller.run(action);
    },
    listen,
  );
  // Whatever the user does may change the picture.
  for (const type of ['keydown', 'pointerdown', 'pointermove', 'wheel'] as const) {
    window.addEventListener(type, () => ctx.wake(), { ...listen, capture: true, passive: true });
  }
  // The output frame is refitted whenever its area (the window minus the bars) changes size.
  const resizeObserver = new ResizeObserver(() => {
    ctx.wake();
    controller.current?.renderer.resize();
  });
  resizeObserver.observe(ctx.chrome.stage);
  // A hidden window gets no animation frames, which would leave the loops
  // sounding and nothing drawn: the playback pauses instead.
  document.addEventListener(
    'visibilitychange',
    () => {
      ctx.wake();
      if (document.visibilityState === 'hidden') controller.pauseWhileAway();
      else controller.cameBack();
    },
    listen,
  );
  window.addEventListener('focus', () => controller.cameBack(), listen);
  const stopFullScreen = fullScreen.subscribe((on) => ctx.loaded?.panel.setFullscreen(on));
  // A file dropped here is not an import; without this the page would open it.
  for (const type of ['dragover', 'drop'] as const) {
    window.addEventListener(type, (event) => event.preventDefault(), listen);
  }
  return () => {
    resizeObserver.disconnect();
    stopFullScreen();
  };
}
