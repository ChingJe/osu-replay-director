// The worker thread that inspects media files with core's `inspectMedia`, a part at a time, so that
// a large file or a slow disk never holds up the main process. One request at a time.

import { parentPort } from 'node:worker_threads';
import { inspectMedia } from '@ord/core';
import { OrdError } from '../errors.ts';
import { openFileBytes } from '../fs/file-bytes.ts';
import { announceReady } from './worker-thread.ts';
import type { InspectReply, InspectRequest } from './inspector.ts';

function answer(request: InspectRequest): InspectReply {
  try {
    const opened = openFileBytes(request.file);
    try {
      return {
        id: request.id,
        ok: true,
        facts: inspectMedia(opened.bytes),
        bytes: opened.bytes.length,
      };
    } finally {
      opened.close();
    }
  } catch (error) {
    const code = error instanceof OrdError ? error.code : 'INTERNAL';
    const message = error instanceof OrdError ? error.message : 'The file could not be inspected.';
    return { id: request.id, ok: false, code, message };
  }
}

parentPort?.on('message', (request: InspectRequest) => {
  parentPort?.postMessage(answer(request));
});
announceReady();
