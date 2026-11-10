import { describe, expect, it } from 'vitest';
import { ExportFailure } from '../src/export/export-failure.ts';
import { drainGlErrors, failOnOwnErrors, withPlainState } from '../src/export/gl-state.ts';

const INVALID_OPERATION = 0x0502;

/** A context with error flags pending, a scissor test and a colour mask to keep track of. */
function fakeGl(options: { errors?: number[]; scissor?: boolean; mask?: boolean[] } = {}) {
  const errors = [...(options.errors ?? [])];
  const state = {
    getError: 0,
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
    getParameter: () => [...state.mask],
    colorMask: (r: boolean, g: boolean, b: boolean, a: boolean) => {
      state.mask = [r, g, b, a];
    },
    raiseNow: (code: number) => errors.push(code),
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
    expect((failed as Error).message).toContain('1282');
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
    withPlainState(gl, () => {
      state.seen = { scissor: state.scissor, mask: [...state.mask] };
    });
    expect(state.seen).toEqual({ scissor: false, mask: [true, true, true, true] });
    expect(state.scissor).toBe(true);
    expect(state.mask).toEqual([true, false, true, false]);
  });

  it('puts them back when the work throws, and does not turn on a scissor test that was off', () => {
    const { gl, state } = fakeGl({ scissor: true, mask: [false, false, false, false] });
    expect(() =>
      withPlainState(gl, () => {
        throw new Error('a GL call threw');
      }),
    ).toThrow('a GL call threw');
    expect(state.scissor).toBe(true);
    expect(state.mask).toEqual([false, false, false, false]);

    const off = fakeGl({ scissor: false });
    withPlainState(off.gl, () => {});
    expect(off.state.scissor).toBe(false);
  });
});
