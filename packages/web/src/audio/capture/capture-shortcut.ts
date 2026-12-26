/**
 * Test builds only: Ctrl+Alt+Shift+D writes the audio capture (the last 30 s of what the preview
 * and the player played, and what the page did) to a folder and says where. The page's owner gives
 * the way to write the files and to tell the user, so that this folder needs neither.
 */

import { audioCapture } from './audio-capture.ts';

export interface CaptureShortcutHost {
  /** Writes the files into a new folder; resolves to its path. */
  save(files: { name: string; data: ArrayBuffer }[]): Promise<string>;
  /** Tells the user. */
  say(message: string, kind: 'info' | 'error'): void;
}

/** Listens for the shortcut on `target` until the function returned is called. */
export function installCaptureShortcut(target: Window, host: CaptureShortcutHost): () => void {
  const capture = audioCapture;
  if (capture === null) return () => {};
  const write = async (): Promise<string> => {
    capture.event('page', 'capture written');
    const files = capture.files().map(({ name, data }) => ({
      name,
      data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer,
    }));
    return host.save(files);
  };
  const listener = (event: KeyboardEvent): void => {
    if (!(event.ctrlKey && event.altKey && event.shiftKey && event.code === 'KeyD')) return;
    event.preventDefault();
    event.stopPropagation();
    write().then(
      (folder) => host.say(`Audio capture saved to ${folder}`, 'info'),
      (error: unknown) =>
        host.say(`The audio capture could not be saved: ${String(error)}`, 'error'),
    );
  };
  target.addEventListener('keydown', listener, true);
  return () => target.removeEventListener('keydown', listener, true);
}
