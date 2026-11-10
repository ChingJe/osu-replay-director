import { describe, expect, it } from 'vitest';
import { ExportFailure } from '../src/export/export-failure.ts';
import {
  ERROR_CHECK_EVERY,
  READ_AHEAD,
  createReadbackRing,
  drainGlErrors,
} from '../src/export/gl-readback-ring.ts';

const ALREADY_SIGNALED = 1;
const TIMEOUT_EXPIRED = 2;
const CONDITION_SATISFIED = 3;
const WAIT_FAILED = 4;
const NO_ERROR = 0;
const INVALID_OPERATION = 0x0502;

/** The few calls of a WebGL 2 context the ring makes, with a fence the test controls. */
function fakeGl(options: { waits?: number[]; errors?: number[] } = {}) {
  const calls = { getError: 0, deleteSync: 0, deleteBuffer: 0, created: 0 };
  const waits = [...(options.waits ?? [])];
  const errors = [...(options.errors ?? [])];
  const gl = {
    PIXEL_PACK_BUFFER: 1,
    STREAM_READ: 2,
    SYNC_GPU_COMMANDS_COMPLETE: 3,
    ALREADY_SIGNALED,
    TIMEOUT_EXPIRED,
    CONDITION_SATISFIED,
    WAIT_FAILED,
    NO_ERROR,
    createBuffer: () => ({ id: calls.created++ }),
    bindBuffer: () => {},
    bufferData: () => {},
    deleteBuffer: () => {
      calls.deleteBuffer++;
    },
    fenceSync: () => ({}),
    flush: () => {},
    // Answers from the list, then signalled.
    clientWaitSync: () => waits.shift() ?? ALREADY_SIGNALED,
    deleteSync: () => {
      calls.deleteSync++;
    },
    getBufferSubData: (_target: number, _offset: number, into: Uint8Array) => into.fill(7),
    getError: () => {
      calls.getError++;
      return errors.shift() ?? NO_ERROR;
    },
  };
  return { gl: gl as unknown as WebGL2RenderingContext, calls };
}

/** Starts a read and finishes it at once. */
async function readOnce(ring: ReturnType<typeof createReadbackRing>, into: Uint8Array) {
  ring.start(() => {});
  await ring.finish(into);
}

describe('the read-back ring', () => {
  it('copies a read out once the fence is passed, however many polls that takes', async () => {
    const { gl, calls } = fakeGl({
      waits: [TIMEOUT_EXPIRED, TIMEOUT_EXPIRED, CONDITION_SATISFIED],
    });
    const ring = createReadbackRing(gl, 4);
    const into = new Uint8Array(4);
    await readOnce(ring, into);
    expect([...into]).toEqual([7, 7, 7, 7]);
    expect(calls.deleteSync).toBe(1);
    ring.dispose();
    expect(calls.deleteBuffer).toBe(READ_AHEAD + 1);
  });

  it('refuses a read when all its buffers are on their way', () => {
    const { gl } = fakeGl();
    const ring = createReadbackRing(gl, 4);
    for (let i = 0; i < READ_AHEAD + 1; i++) ring.start(() => {});
    expect(() => ring.start(() => {})).toThrow('full');
  });

  it('gives up with a message for the user when the GPU never passes the fence', async () => {
    const forever = Array<number>(100_000).fill(TIMEOUT_EXPIRED);
    const { gl } = fakeGl({ waits: forever });
    const ring = createReadbackRing(gl, 4, { deadlineMs: 40 });
    ring.start(() => {});
    const failed = await ring.finish(new Uint8Array(4)).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failed).toBeInstanceOf(ExportFailure);
    expect((failed as Error).message).toMatch(/graphics/i);
  });

  it('stops waiting when cancelled', async () => {
    const { gl } = fakeGl({ waits: Array<number>(100_000).fill(TIMEOUT_EXPIRED) });
    const ring = createReadbackRing(gl, 4, { deadlineMs: 60_000 });
    ring.start(() => {});
    const abort = new AbortController();
    const finishing = ring.finish(new Uint8Array(4), abort.signal).then(
      () => 'finished',
      (error: unknown) => (error as Error).message,
    );
    abort.abort();
    expect(await finishing).toMatch(/cancel/i);
  });

  it('fails when the GPU says it could not finish', async () => {
    const { gl } = fakeGl({ waits: [WAIT_FAILED] });
    const ring = createReadbackRing(gl, 4);
    ring.start(() => {});
    await expect(ring.finish(new Uint8Array(4))).rejects.toBeInstanceOf(ExportFailure);
  });

  it('reads the GL errors now and then, and fails the export on one instead of sending zeros', async () => {
    const { gl, calls } = fakeGl();
    const ring = createReadbackRing(gl, 4);
    const into = new Uint8Array(4);
    for (let i = 0; i < 3 * ERROR_CHECK_EVERY; i++) await readOnce(ring, into);
    // A cheap check: once for the first frame and then every so many, not every frame.
    expect(calls.getError).toBeGreaterThanOrEqual(3);
    expect(calls.getError).toBeLessThanOrEqual(8);

    const broken = fakeGl({ errors: [INVALID_OPERATION] });
    const ring2 = createReadbackRing(broken.gl, 4);
    const failed = await readOnce(ring2, into).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failed).toBeInstanceOf(ExportFailure);
    expect((failed as Error).message).toContain('1282');
  });
});

describe('draining the GL errors', () => {
  it('reads every flag, and answers the first', () => {
    const { gl, calls } = fakeGl({ errors: [INVALID_OPERATION, 0x0501, 0x0505] });
    expect(drainGlErrors(gl)).toBe(INVALID_OPERATION);
    // Three flags and the call that found none.
    expect(calls.getError).toBe(4);
  });

  it('stops when the context keeps reporting an error', () => {
    const { gl, calls } = fakeGl({ errors: Array<number>(1000).fill(INVALID_OPERATION) });
    expect(drainGlErrors(gl)).toBe(INVALID_OPERATION);
    expect(calls.getError).toBeLessThan(100);
  });
});
