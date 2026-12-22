/**
 * `thumbnail.save`: the page sends the PNG it drew and the name to offer; the main process
 * checks the bytes are a sound PNG of one of the thumbnail sizes, shows the save dialog and
 * writes the file. The page never names a path.
 */
import path from 'node:path';
import {
  ImageProblem,
  MAX_THUMBNAIL_BYTES,
  THUMBNAIL_SIZES,
  checkImageLimits,
  readPng,
} from '@ord/core';
import type { ThumbnailChannels } from '@ord/core';
import { OrdError, filesystemFailure, writeFileAtomic } from '@ord/server';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import { offeredFileName, withExtension } from '../files/save-files.ts';
import type { SaveDialogOptions } from '../files/save-files.ts';
import type { DialogPurpose } from '../files/dialog-folders.ts';

export interface ThumbnailHandlerContext {
  /** Shows the save dialog; resolves to the chosen path, null when cancelled. */
  showSaveDialog(options: SaveDialogOptions, purpose: DialogPurpose): Promise<string | null>;
}

const EXTENSION = '.png';

/**
 * BAD_REQUEST, saying why, unless `bytes` are a whole PNG of one of the thumbnail sizes within
 * the thumbnail's own size limit (a 4K thumbnail may be larger than the pictures added to a
 * video may) and nothing after its end.
 */
export function checkThumbnailPng(bytes: Uint8Array): void {
  const refuse = (why: string): never => {
    throw new OrdError('BAD_REQUEST', `The thumbnail cannot be saved: ${why}`);
  };
  if (bytes.length > MAX_THUMBNAIL_BYTES) {
    refuse(`it is larger than ${MAX_THUMBNAIL_BYTES / 1024 / 1024} MB.`);
  }
  let png: ReturnType<typeof readPng>;
  try {
    png = readPng(bytes);
    checkImageLimits(png.info);
  } catch (error) {
    if (error instanceof ImageProblem) refuse(error.message);
    throw error;
  }
  if (png.end !== bytes.length) refuse('there is data after the end of the PNG picture.');
  const { width, height } = png.info;
  if (!THUMBNAIL_SIZES.some((size) => size.width === width && size.height === height)) {
    refuse(`a thumbnail cannot be ${width}×${height}.`);
  }
}

export function createThumbnailHandlers(
  context: ThumbnailHandlerContext,
): Pick<IpcHandlers, keyof ThumbnailChannels> {
  return {
    'thumbnail.save': async ({ png, name }) => {
      const bytes = png instanceof Uint8Array ? png : new Uint8Array(png);
      checkThumbnailPng(bytes);
      const chosen = await context.showSaveDialog(
        {
          title: 'Export the thumbnail',
          defaultPath: offeredFileName(name, EXTENSION, 'thumbnail'),
          // Only PNG, so that the dialog itself adds the extension (where the system's dialog
          // does) and asks before replacing a file of that name.
          filters: [{ name: 'PNG pictures', extensions: ['png'] }],
          properties: ['showOverwriteConfirmation'],
        },
        'export-thumbnail',
      );
      if (chosen === null) return null;
      const file = await withExtension(chosen, EXTENSION);
      try {
        await writeFileAtomic(file, bytes);
      } catch (error) {
        throw filesystemFailure(error, 'the thumbnail was not saved', 'write') ?? error;
      }
      return { fileName: path.basename(file), bytes: bytes.length };
    },
  };
}
