/**
 * The worker thread that makes media indexes (see `media-indexer.ts`): it reads a media file a
 * part at a time with core's `buildMediaIndex` and writes the index to a temporary file beside
 * the one asked for, then renames it, so that a reader never sees half an index. One request at
 * a time: `{ id, file, key, out }` is answered with `{ id, ok: true }` or `{ id, ok: false, code,
 * message }`.
 */

import { closeSync, openSync, renameSync, rmSync, writeSync } from 'node:fs';
import { parentPort } from 'node:worker_threads';
import { VideoProblem, buildMediaIndex } from '@ord/core';
import { OrdError } from '../errors.ts';
import { openFileBytes } from '../fs/file-bytes.ts';
import { temporaryName } from './index-temporary.ts';
import { announceReady } from './worker-thread.ts';
import type { IndexReply, IndexRequest } from './media-indexer.ts';

function answer(request: IndexRequest): IndexReply {
  const temporary = temporaryName(String(request.out), request.id);
  try {
    const opened = openFileBytes(request.file);
    try {
      const parts = buildMediaIndex(opened.bytes, request.key);
      if (request.out === null) return { id: request.id, ok: true };
      const handle = openSync(temporary, 'w');
      try {
        for (const part of parts) {
          let done = 0;
          while (done < part.length) done += writeSync(handle, part, done, part.length - done);
        }
      } finally {
        closeSync(handle);
      }
      renameSync(temporary, request.out);
    } finally {
      opened.close();
    }
    return { id: request.id, ok: true };
  } catch (error) {
    rmSync(temporary, { force: true });
    if (error instanceof OrdError) {
      return { id: request.id, ok: false, code: error.code, message: error.message };
    }
    if (error instanceof VideoProblem) {
      return { id: request.id, ok: false, code: 'UNSUPPORTED_TYPE', message: error.message };
    }
    return {
      id: request.id,
      ok: false,
      code: 'INTERNAL',
      message: 'The file could not be indexed.',
    };
  }
}

parentPort?.on('message', (request: IndexRequest) => {
  parentPort?.postMessage(answer(request));
});
announceReady();
