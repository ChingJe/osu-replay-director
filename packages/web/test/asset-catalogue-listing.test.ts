/**
 * What happens to the library's files while they are being listed: the listing was read before,
 * so it neither has a file that came in nor lacks one that was moved to the trash.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetInfo } from '@ord/core';

let answer: (list: AssetInfo[]) => void = () => {};
vi.mock('../src/ipc.ts', () => ({
  call: (channel: string) =>
    channel === 'assets.list'
      ? new Promise((resolve) => {
          answer = resolve;
        })
      : Promise.resolve([]),
}));
const { assetName, forgetAsset, hasAsset, knownAssets, refreshAssets, rememberAsset } =
  await import('../src/assets/asset-catalogue.ts');

const file = (digit: string, name = `${digit}.png`): AssetInfo => ({
  sha256: digit.repeat(64),
  type: 'png',
  name,
  bytes: 1,
  durationMs: null,
  lastUsedMs: 0,
});
const [old, other, added] = [file('1'), file('2'), file('3')];

/** Lists the library, which answers `list`, with `meanwhile` done before the answer. */
async function listing(list: AssetInfo[], meanwhile: () => void = () => {}): Promise<void> {
  const done = refreshAssets();
  meanwhile();
  answer(list);
  await done;
}

describe('a file that changes while the library is being listed', () => {
  beforeEach(() => listing([old, other]));

  it('stays when it was imported', async () => {
    await listing([old, other], () => rememberAsset(added));
    expect([...knownAssets().values()]).toEqual([old, other, added]);
    // The next listing says what there is.
    await listing([old]);
    expect([...knownAssets().values()]).toEqual([old]);
  });

  it('stays away when it was moved to the trash', async () => {
    await listing([old, other], () => forgetAsset(old.sha256));
    expect([...knownAssets().values()]).toEqual([other]);
  });

  it('is as the last of an import and a move to the trash left it', async () => {
    await listing([old, other], () => {
      rememberAsset(added);
      forgetAsset(added.sha256);
      forgetAsset(old.sha256);
      rememberAsset(file('1', 'again.png'));
    });
    expect(hasAsset(added.sha256)).toBe(false);
    expect(hasAsset(old.sha256)).toBe(true);
    expect(assetName(old.sha256)).toBe('again.png');
  });
});
