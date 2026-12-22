import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { solidPng, statingSize } from '../../../test-support/images.ts';
import { until } from '../../../test-support/timing.ts';
import { checkedImage } from '../src/ui/checked-image.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';

const PNG = solidPng(2, 2, [1, 2, 3, 255]);

function serve(bytes: Uint8Array | null): void {
  vi.stubGlobal('fetch', async () =>
    bytes === null
      ? new Response('', { status: 404 })
      : new Response(new Blob([Uint8Array.from(bytes)])),
  );
}

/** The image of a picture, on the page. */
function shown(): FakeElement & { src?: string } {
  const image = checkedImage('ord://beatmapset/a/bg.png') as unknown as FakeElement;
  FakeElement.body.append(image);
  return image;
}

describe('checkedImage', () => {
  beforeEach(() => {
    installFakeDom();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:picture');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows the picture that was checked, and lets go of its bytes once it is loaded', async () => {
    serve(PNG);
    const image = shown();
    await until(() => image.src !== undefined);
    expect(image.src).toBe('blob:picture');
    expect(image.classList.contains('is-in')).toBe(false);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    image.dispatch('load');
    expect(image.classList.contains('is-in')).toBe(true);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture');
  });

  it.each([
    ['too large', statingSize(PNG, 9000, 9000)],
    ['missing', null],
  ])('leaves the page without a source when the picture is %s', async (_, bytes) => {
    serve(bytes);
    const image = shown();
    await until(() => !image.isConnected);
    expect(image.src).toBeUndefined();
  });

  it('leaves the page when the picture cannot be decoded', async () => {
    serve(PNG);
    const image = shown();
    await until(() => image.src !== undefined);
    image.dispatch('error');
    expect(image.isConnected).toBe(false);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture');
  });
});
