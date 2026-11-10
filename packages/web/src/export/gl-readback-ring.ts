/**
 * An asynchronous read-back of the GPU's frames: `readPixels` into a pixel buffer object
 * (the call returns at once), a fence behind it, and the bytes copied out once the fence has
 * been passed, so that the GPU draws the next frames while the CPU works on this one. A ring of
 * buffers holds the reads that are on their way, oldest first.
 */

/** Reads the GPU may be working on while the CPU deals with the oldest. */
export const READ_AHEAD = 2;

export interface ReadbackRing {
  /** How many reads may be on their way at once. */
  readonly depth: number;
  /** Reads that are on their way. */
  readonly pending: number;
  /**
   * Starts a read: `issue` is called with a pixel buffer bound and makes the `readPixels` call
   * with offset 0. Fails when `depth` reads are on their way.
   */
  start(issue: () => void): void;
  /** Copies the oldest read's bytes to `into` once the GPU has finished it. */
  finish(into: Uint8Array): Promise<void>;
  dispose(): void;
}

/** Lets the event loop turn (a message, not a timer, which a page may delay by milliseconds). */
function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/** Waits until `sync` has been passed by the GPU. */
async function passed(gl: WebGL2RenderingContext, sync: WebGLSync): Promise<void> {
  for (;;) {
    const status = gl.clientWaitSync(sync, 0, 0);
    if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) return;
    if (status === gl.WAIT_FAILED) throw new Error('The GPU could not finish reading the frame.');
    await nextTurn();
  }
}

export function createReadbackRing(
  gl: WebGL2RenderingContext,
  bytes: number,
  depth: number,
): ReadbackRing {
  const buffers: WebGLBuffer[] = [];
  for (let i = 0; i < depth; i++) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
    buffers.push(buffer);
  }
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  const reads: Array<{ buffer: WebGLBuffer; sync: WebGLSync }> = [];
  let next = 0;
  return {
    depth,
    get pending() {
      return reads.length;
    },
    start(issue) {
      if (reads.length >= depth) throw new Error('The read-back ring is full.');
      const buffer = buffers[next]!;
      next = (next + 1) % depth;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      issue();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) throw new Error('The GPU gave no fence.');
      // The fence only moves once the commands have been sent.
      gl.flush();
      reads.push({ buffer, sync });
    },
    async finish(into) {
      const read = reads[0];
      if (!read) throw new Error('No read is on its way.');
      await passed(gl, read.sync);
      reads.shift();
      gl.deleteSync(read.sync);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, read.buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, into);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    },
    dispose() {
      for (const read of reads) gl.deleteSync(read.sync);
      reads.length = 0;
      for (const buffer of buffers) gl.deleteBuffer(buffer);
    },
  };
}
