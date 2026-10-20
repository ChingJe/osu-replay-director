import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  SYNTHETIC_REALM,
  describeWithHelper,
  helperExecutable,
} from '../../../test-support/helper.ts';
import { snapshotTree } from '../../../test-support/stable-install.ts';
import { HelperClient } from '../src/helper/client.ts';
import { nodeDetectHost } from '../src/installs/detect.ts';
import { lazerCacheDir } from '../src/installs/lazer/lazer-scan.ts';
import { LocalSources } from '../src/installs/sources.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

// The helper's synthetic database (see `SyntheticLazerRealm.cs`): set A has an osu! and a
// taiko difficulty, set B is being deleted; a built-in skin without files, a user skin and a
// deleted one; four scores whose "replay files" are not replays.
const SET_A = '0a7c4c5e-3b1f-4c55-9a51-111111111111';
const USER_SKIN = '2a000000-0000-4000-8000-000000000002';

describeWithHelper('LocalSources with the real helper', () => {
  let root: string;
  let lazer: string;
  let helper: HelperClient;
  let sources: LocalSources;

  beforeEach(async () => {
    root = await makeTempRoot();
    lazer = path.join(root, 'lazer');
    await mkdir(path.join(lazer, 'files'), { recursive: true });
    await copyFile(SYNTHETIC_REALM, path.join(lazer, 'client.realm'));
    const cacheDir = path.join(root, 'cache');
    helper = new HelperClient({
      executable: helperExecutable(),
      cacheDir: lazerCacheDir(cacheDir),
    });
    sources = new LocalSources({
      settingsFile: path.join(root, 'local-sources.json'),
      cacheDir,
      helper,
      host: {
        ...nodeDetectHost(),
        env: { ORD_STABLE_PATH: path.join(root, 'none'), ORD_LAZER_PATH: lazer },
        homedir: path.join(root, 'home'),
        queryRegistry: async () => null,
      },
    });
  });

  afterEach(async () => {
    await sources.close();
    await helper.close();
    await removeTempRoot(root);
  });

  it("reads the helper's index of a lazer database, and only reads the folder", async () => {
    const before = await snapshotTree(lazer);
    await sources.start();
    await sources.idle();
    expect(sources.statuses()[1]).toMatchObject({
      state: 'ready',
      counts: { beatmapSets: 1, skins: 1, replays: 0 },
    });
    const [set] = sources.listBeatmapSets('lazer');
    expect(set).toMatchObject({ id: `lazer:${SET_A}`, title: 'Title', artist: 'Artist' });
    expect(set!.difficulties).toEqual([
      expect.objectContaining({
        filename: 'Artist - Title (Mapper) [Normal].osu',
        version: 'Normal',
        md5: '0123456789abcdef0123456789abcdef',
        audio: 'audio.mp3',
        background: 'bg.jpg',
        ar: 9,
        cs: 4.2,
      }),
    ]);
    expect(sources.listSkins('lazer').map((skin) => skin.id)).toEqual([`lazer:${USER_SKIN}`]);
    expect(await snapshotTree(lazer)).toEqual(before);
  });
});
