import { describe, expect, it } from 'vitest';
import { graphicsAdapterName } from '../src/export/graphics-adapter.ts';
import type { AdapterContext } from '../src/export/graphics-adapter.ts';

const UNMASKED = 37446;
const RENDERER = 7937;

function context(values: Record<number, unknown>, hasInfo = true): AdapterContext {
  return {
    RENDERER,
    getExtension: () => (hasInfo ? { UNMASKED_RENDERER_WEBGL: UNMASKED } : null),
    getParameter: (parameter) => values[parameter],
  };
}

describe('graphicsAdapterName', () => {
  it('reads the unmasked renderer when the driver gives it', () => {
    expect(
      graphicsAdapterName(context({ [UNMASKED]: ' Example GPU 9000 ', [RENDERER]: 'WebKit' })),
    ).toBe('Example GPU 9000');
  });

  it('falls back to the plain renderer string without the extension', () => {
    expect(graphicsAdapterName(context({ [RENDERER]: 'Plain GPU' }, false))).toBe('Plain GPU');
  });

  it('gives null for an empty or missing name, and when the context throws', () => {
    expect(graphicsAdapterName(context({ [UNMASKED]: '  ' }))).toBeNull();
    expect(graphicsAdapterName(context({}))).toBeNull();
    const broken: AdapterContext = {
      RENDERER,
      getExtension: () => {
        throw new Error('lost context');
      },
      getParameter: () => '',
    };
    expect(graphicsAdapterName(broken)).toBeNull();
  });

  it('cuts a very long name', () => {
    expect(graphicsAdapterName(context({ [UNMASKED]: 'G'.repeat(500) }))?.length).toBe(200);
  });
});
