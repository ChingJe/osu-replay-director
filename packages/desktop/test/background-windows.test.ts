import { describe, expect, it } from 'vitest';
import {
  backgroundSwitches,
  backgroundWindowOptions,
  backgroundWindowsRequested,
  positionOutside,
} from '../src/background-windows.ts';

describe('backgroundWindowsRequested', () => {
  it('needs the variable', () => {
    expect(backgroundWindowsRequested(false, {})).toBe(false);
    expect(backgroundWindowsRequested(false, { ORD_TEST_BACKGROUND_WINDOWS: '0' })).toBe(false);
    expect(backgroundWindowsRequested(false, { ORD_TEST_BACKGROUND_WINDOWS: '1' })).toBe(true);
  });

  it('is ignored by a packaged build', () => {
    expect(backgroundWindowsRequested(true, { ORD_TEST_BACKGROUND_WINDOWS: '1' })).toBe(false);
  });
});

describe('positionOutside', () => {
  const displays = [
    { x: 0, y: 0, width: 1920, height: 1080 },
    { x: -1280, y: 100, width: 1280, height: 1024 },
  ];

  it('is left of the union of the screens', () => {
    const { x, y } = positionOutside(displays, 1280);
    expect(x + 1280).toBeLessThan(-1280);
    expect(y).toBe(0);
  });
});

describe('backgroundWindowOptions', () => {
  const displays = [{ x: 0, y: 0, width: 1920, height: 1080 }];

  it('skips the taskbar and the screens only in the background', () => {
    expect(backgroundWindowOptions(true, displays, 800)).toMatchObject({ skipTaskbar: true });
    expect(backgroundWindowOptions(true, displays, 800).x).toBeLessThan(-800);
    expect(backgroundWindowOptions(false, displays, 800)).toEqual({});
  });
});

describe('backgroundSwitches', () => {
  it('names the occlusion feature', () => {
    expect(backgroundSwitches('')[0]).toEqual(['disable-features', 'CalculateNativeWinOcclusion']);
  });

  it('keeps the features already disabled and does not repeat itself', () => {
    expect(backgroundSwitches('A,B')[0]).toEqual([
      'disable-features',
      'A,B,CalculateNativeWinOcclusion',
    ]);
    expect(backgroundSwitches('CalculateNativeWinOcclusion')[0]).toEqual([
      'disable-features',
      'CalculateNativeWinOcclusion',
    ]);
  });
});
