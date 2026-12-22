import { describe, expect, it } from 'vitest';
import { ExportFailure } from '../src/export/export-failure.ts';
import {
  ERROR_CHECK_EVERY,
  createReaderGuard,
  drainGlErrors,
  failOnOwnErrors,
  withPlainState,
} from '../src/export/gl-state.ts';

const INVALID_OPERATION = 0x0502;

/** A context with error flags pending, a scissor test and a colour mask to keep track of. */
function fakeGl(options: { errors?: number[]; scissor?: boolean; mask?: boolean[] } = {}) {
  const errors = [...(options.errors ?? [])];
  const listeners = new Map<string, () => void>();
  const state = {
    getError: 0,
    getParameter: 0,
    lostChecks: 0,
    contextLost: false,
    listeners,
    scissor: options.scissor ?? false,
    mask: options.mask ?? [true, true, true, true],
    /** What the work saw. */
    seen: { scissor: true, mask: [] as boolean[] },
    /** What the work does to the errors. */
    raise: [] as number[],
  };
  const gl = {
    NO_ERROR: 0,
    SCISSOR_TEST: 1,
    COLOR_WRITEMASK: 2,
    getError: () => {
      state.getError++;
      return errors.shift() ?? 0;
    },
    isEnabled: () => state.scissor,
    enable: () => {
      state.scissor = true;
    },
    disable: () => {
      state.scissor = false;
    },
    getParameter: () => {
      state.getParameter++;
      return [...state.mask];
    },
    colorMask: (r: boolean, g: boolean, b: boolean, a: boolean) => {
      state.mask = [r, g, b, a];
    },
    raiseNow: (code: number) => errors.push(code),
    isContextLost: () => {
      state.lostChecks++;
      return state.contextLost;
    },
    canvas: {
      addEventListener: (name: string, listener: () => void) => listeners.set(name, listener),
      removeEventListener: (name: string) => listeners.delete(name),
    },
  };
  return { gl: gl as unknown as WebGL2RenderingContext & { raiseNow(code: number): void }, state };
}

describe('draining the GL errors', () => {
  it('reads every flag, and answers the first', () => {
    const { gl, state } = fakeGl({ errors: [INVALID_OPERATION, 0x0501, 0x0505] });
    expect(drainGlErrors(gl)).toBe(INVALID_OPERATION);
    // Three flags and the call that found none.
    expect(state.getError).toBe(4);
  });

  it('stops when the context keeps reporting an error', () => {
    const { gl, state } = fakeGl({ errors: Array<number>(1000).fill(INVALID_OPERATION) });
    expect(drainGlErrors(gl)).toBe(INVALID_OPERATION);
    expect(state.getError).toBeLessThan(100);
  });
});

describe('failing on the reader’s own errors', () => {
  it('does not blame the reader for an error raised by other work before', () => {
    const { gl } = fakeGl({ errors: [INVALID_OPERATION] });
    let ran = false;
    failOnOwnErrors(gl, () => {
      ran = true;
    });
    expect(ran).toBe(true);
  });

  it('fails with a message for the user when its own calls raise an error', () => {
    const { gl } = fakeGl();
    const failed = (() => {
      try {
        failOnOwnErrors(gl, () => gl.raiseNow(INVALID_OPERATION));
        return null;
      } catch (error) {
        return error;
      }
    })();
    expect(failed).toBeInstanceOf(ExportFailure);
    expect((failed as Error).message).toContain('graphics card stopped');
  });

  it('finds the error of the last frame too, as of any other', () => {
    const { gl } = fakeGl();
    for (let frame = 0; frame < 10; frame++) {
      const raise = frame === 9;
      const run = () =>
        failOnOwnErrors(gl, () => {
          if (raise) gl.raiseNow(INVALID_OPERATION);
        });
      if (raise) expect(run).toThrow(ExportFailure);
      else run();
    }
  });
});

describe('the state around the reader’s own calls', () => {
  it('has the scissor test off and the mask full inside, and puts both back', () => {
    const { gl, state } = fakeGl({ scissor: true, mask: [true, false, true, false] });
    withPlainState(gl, [true, false, true, false], () => {
      state.seen = { scissor: state.scissor, mask: [...state.mask] };
    });
    expect(state.seen).toEqual({ scissor: false, mask: [true, true, true, true] });
    expect(state.scissor).toBe(true);
    expect(state.mask).toEqual([true, false, true, false]);
  });

  it('puts them back when the work throws, and does not turn on a scissor test that was off', () => {
    const { gl, state } = fakeGl({ scissor: true, mask: [false, false, false, false] });
    expect(() =>
      withPlainState(gl, [false, false, false, false], () => {
        throw new Error('a GL call threw');
      }),
    ).toThrow('a GL call threw');
    expect(state.scissor).toBe(true);
    expect(state.mask).toEqual([false, false, false, false]);

    const off = fakeGl({ scissor: false });
    withPlainState(off.gl, [true, true, true, true], () => {});
    expect(off.state.scissor).toBe(false);
  });
});

describe('what a reader asks the GPU process for, once', () => {
  it('asks for the colour mask once when it is made, not for every frame', () => {
    const { gl, state } = fakeGl({ mask: [true, true, true, false] });
    const guard = createReaderGuard(gl);
    expect(state.getParameter).toBe(1);
    for (let frame = 0; frame < 100; frame++) guard.plain(() => guard.run(() => {}));
    expect(state.getParameter).toBe(1);
  });

  it('gives back the mask the context had when it was made', () => {
    const { gl, state } = fakeGl({ mask: [true, true, true, false] });
    const guard = createReaderGuard(gl);
    // Inside the work the mask is full; afterwards it is as it was at the start.
    let inside: boolean[] = [];
    state.mask = [true, false, false, true];
    guard.plain(() => {
      inside = [...state.mask];
    });
    expect(inside).toEqual([true, true, true, true]);
    expect(state.mask).toEqual([true, true, true, false]);
  });

  it('asks whether the context is lost once for a frame', () => {
    const { gl, state } = fakeGl();
    const guard = createReaderGuard(gl);
    for (let frame = 0; frame < 50; frame++) guard.run(() => {});
    expect(state.lostChecks).toBe(50);
  });
});

describe('the checks of a reader, made now and then', () => {
  const noop = (): void => {};

  it('look at the error flags for the first read and every 60th, not for every frame', () => {
    const { gl, state } = fakeGl();
    const guard = createReaderGuard(gl);
    for (let read = 0; read < 200; read++) guard.run(noop);
    // Checks at reads 0, 60, 120 and 180; each reads the flags before and after.
    expect(state.getError).toBe(4 * 2);
    expect(ERROR_CHECK_EVERY).toBe(60);
  });

  it('fail on an error of the reader’s own calls at a read that is checked', () => {
    const { gl } = fakeGl();
    const guard = createReaderGuard(gl);
    expect(() => guard.run(() => gl.raiseNow(INVALID_OPERATION))).toThrow(ExportFailure);
    for (let read = 1; read < ERROR_CHECK_EVERY; read++) guard.run(noop);
    // The next checked read, and a failure that lasts is found there.
    expect(() => guard.run(() => gl.raiseNow(INVALID_OPERATION))).toThrow(ExportFailure);
  });

  it('do not look at a read that is not checked, and fail on the last one when it is forced', () => {
    const { gl, state } = fakeGl();
    const guard = createReaderGuard(gl);
    guard.run(noop);
    const before = state.getError;
    // An unchecked read raises an error and nobody looks.
    guard.run(() => gl.raiseNow(INVALID_OPERATION));
    expect(state.getError).toBe(before);
    // The end of the export checks once more, and the failure that lasts is found.
    expect(() => guard.run(() => gl.raiseNow(INVALID_OPERATION), true)).toThrow(ExportFailure);
  });

  it('do not blame the reader for an error pending from other work', () => {
    const { gl } = fakeGl({ errors: [INVALID_OPERATION] });
    const guard = createReaderGuard(gl);
    expect(() => guard.run(noop)).not.toThrow();
    expect(() => guard.run(noop, true)).not.toThrow();
  });

  it('fail at once when the context is lost, by its event or by asking', () => {
    const { gl, state } = fakeGl();
    const guard = createReaderGuard(gl);
    guard.run(noop);
    state.listeners.get('webglcontextlost')?.();
    const failed = (() => {
      try {
        guard.checkContext();
        return null;
      } catch (error) {
        return error;
      }
    })();
    expect(failed).toBeInstanceOf(ExportFailure);
    expect((failed as Error).message).toContain('graphics card stopped');
    expect(() => guard.run(noop)).toThrow(ExportFailure);

    const other = fakeGl();
    const second = createReaderGuard(other.gl);
    other.state.contextLost = true;
    expect(() => second.run(noop)).toThrow(ExportFailure);
  });

  it('stop listening when released', () => {
    const { gl, state } = fakeGl();
    const guard = createReaderGuard(gl);
    expect(state.listeners.has('webglcontextlost')).toBe(true);
    guard.dispose();
    expect(state.listeners.has('webglcontextlost')).toBe(false);
  });
});
