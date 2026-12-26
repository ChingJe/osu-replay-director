// The GPU's texture side, asked once of a WebGL 2 context made only for the question and given
// back at once; null when it cannot be asked, which is asked again a while later.
import { afterEach, describe, expect, it, vi } from 'vitest';

let made = 0;
let lost = 0;

/** A context whose MAX_TEXTURE_SIZE is `side`. */
function contextOf(side: unknown) {
  return {
    MAX_TEXTURE_SIZE: 0x0d33,
    getParameter: (name: number) => (name === 0x0d33 ? side : null),
    getExtension: (name: string) =>
      name === 'WEBGL_lose_context' ? { loseContext: () => lost++ } : null,
  };
}

/** The module fresh, on a page whose canvases give `context`. */
async function limitsWith(context: () => unknown) {
  vi.resetModules();
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      constructor() {
        made++;
      }
      getContext(kind: string) {
        return kind === 'webgl2' ? context() : null;
      }
    },
  );
  return import('../src/render/gpu-limits.ts');
}

afterEach(() => {
  vi.unstubAllGlobals();
  made = 0;
  lost = 0;
});

describe('the GPU’s texture side', () => {
  it('is what the GPU says, asked once, and the context is given back', async () => {
    const limits = await limitsWith(() => contextOf(16_384));
    expect(limits.askedTextureSide()).toBe(16_384);
    expect(limits.askedTextureSide()).toBe(16_384);
    expect(limits.maxTextureSide()).toBe(16_384);
    expect(made).toBe(1);
    expect(lost).toBe(1);
  });

  it('cannot be asked without a WebGL 2 context', async () => {
    const limits = await limitsWith(() => null);
    expect(limits.askedTextureSide()).toBeNull();
    expect(limits.maxTextureSide()).toBe(4096);
  });

  it('cannot be asked when making the context throws', async () => {
    const limits = await limitsWith(() => {
      throw new Error('no GPU process');
    });
    expect(limits.askedTextureSide()).toBeNull();
    expect(limits.maxTextureSide()).toBe(4096);
  });

  it('cannot be asked without OffscreenCanvas, or when the GPU gives no side', async () => {
    let limits = await limitsWith(() => contextOf(0));
    expect(limits.askedTextureSide()).toBeNull();
    expect(lost).toBe(1);
    vi.resetModules();
    vi.stubGlobal('OffscreenCanvas', undefined);
    limits = await import('../src/render/gpu-limits.ts');
    expect(limits.askedTextureSide()).toBeNull();
  });

  it('is asked again a while after it could not be, as a GPU process starts again', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    try {
      let context: unknown = null;
      const limits = await limitsWith(() => context);
      expect(limits.askedTextureSide()).toBeNull();
      context = contextOf(8192);
      expect(limits.askedTextureSide()).toBeNull();
      expect(made).toBe(1);
      vi.advanceTimersByTime(5000);
      expect(limits.askedTextureSide()).toBe(8192);
      expect(limits.askedTextureSide()).toBe(8192);
      expect(made).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
