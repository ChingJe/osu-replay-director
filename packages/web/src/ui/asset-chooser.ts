/**
 * How the editors' forms (the studio, the thumbnail workspace, the export dialogs) choose the
 * files of the elements the user adds: through the main
 * process's open dialog, which checks the file and adds it to the library.
 */

import { SOUND_TYPES, VIDEO_TYPES } from '@ord/core';
import type { AssetType } from '@ord/core';
import { assetName, assetType, rememberAsset } from '../assets/asset-catalogue.ts';
import { audioProblem, isAudioType } from '../assets/audio-files.ts';
import { videoProblem, videoThumbnail } from '../assets/video-files.ts';
import { el } from '../dom.ts';
import { IpcCallError, call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import type { ToastKind } from '../messages.ts';
import { LaterEdit } from '../project/later-edit.ts';
import type { StudioState } from '../project/studio-state.ts';
import type { FileChooser } from './options-form.ts';

const isVideoType = (type: AssetType | null): boolean =>
  type !== null && (VIDEO_TYPES as readonly string[]).includes(type);

/**
 * How the editors' forms choose files: the main process's open dialog adds the file to the
 * library (`dialog.pickAsset`), which checks its structure; a video is then checked here too,
 * for a codec this computer decodes, and a sound file for a sound it decodes within the limits.
 * A file refused is told with `toast`. With `state`, the file is for the project open there: it is
 * given once the user's edit in progress has ended, and not at all when another version was opened
 * meanwhile (told too).
 */
export function libraryFileChooser(
  toast: (message: string, kind?: ToastKind) => void,
  state?: StudioState,
): FileChooser {
  return {
    async pick(types) {
      const work = state === undefined ? null : new LaterEdit(state);
      try {
        const picked = await call('dialog.pickAsset', { types: [...types] });
        if (picked === null) return null;
        rememberAsset(picked);
        if (isVideoType(picked.type)) {
          const problem = await videoProblem(picked.sha256);
          if (problem !== null) {
            toast(problem, 'error');
            return null;
          }
        }
        if (isAudioType(picked.type)) {
          const problem = await audioProblem(picked.sha256);
          if (problem !== null) {
            toast(problem, 'error');
            return null;
          }
        }
        const ready = (await work?.ready()) ?? 'here';
        if (ready === 'other') {
          toast(
            `${picked.name} was added to the library. It was not used: another version was opened.`,
            'warning',
          );
        }
        return ready === 'here' ? picked.sha256 : null;
      } catch (error) {
        // A picture refused or not readable: the main process says why (never with a path).
        const told =
          error instanceof IpcCallError &&
          (error.code === 'UNSUPPORTED_TYPE' || error.code === 'NOT_FOUND');
        toast(told ? error.message : describeError(error), 'error');
        return null;
      }
    },
    name: assetName,
    thumbnail: assetThumbnail,
  };
}

/** A thumbnail of the file `sha256` of the library: a picture, a video's first frame or a note for a sound. */
export function assetThumbnail(sha256: string): HTMLElement {
  return (SOUND_TYPES as readonly string[]).includes(assetType(sha256) ?? '')
    ? el('span', { class: 'studio-file__sound', text: '♪' })
    : isVideoType(assetType(sha256))
      ? videoThumbnail(sha256)
      : el('img', { attrs: { src: `ord://asset/${sha256}`, alt: '', draggable: 'false' } });
}
