/**
 * How the studio's forms choose the files of the elements the user adds: through the main
 * process's open dialog, which checks the file and adds it to the library.
 */

import { IMAGE_TYPES } from '@ord/core';
import type { AssetType, ImageType } from '@ord/core';
import { assetName, rememberAsset } from '../assets/asset-catalogue.ts';
import { IpcCallError, call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import type { ToastKind } from '../ui/toast.ts';
import type { FileChooser } from './options-form.ts';

const isImageType = (type: AssetType): type is ImageType =>
  (IMAGE_TYPES as readonly string[]).includes(type);

/**
 * How the studio's forms choose files: the main process's open dialog adds the file to the
 * library (`dialog.pickAsset`); a file refused is told with `toast`.
 */
export function libraryFileChooser(
  toast: (message: string, kind?: ToastKind) => void,
): FileChooser {
  return {
    async pick(types) {
      try {
        const picked = await call('dialog.pickAsset', { types: types.filter(isImageType) });
        if (picked === null) return null;
        rememberAsset(picked);
        return picked.sha256;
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
  };
}
