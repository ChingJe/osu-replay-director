import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { nodeDetectHost } from '../src/installs/detect.ts';
import { LazerAdapter } from '../src/installs/lazer/lazer-adapter.ts';
import type { LocalSourceSettings } from '../src/installs/settings.ts';
import type { AdapterContext } from '../src/installs/source-adapter.ts';
import { StableAdapter } from '../src/installs/stable/stable-adapter.ts';

const root = path.resolve('/osu');
const songs = path.resolve('/elsewhere/Songs');

function context(settings: LocalSourceSettings): AdapterContext {
  return {
    host: nodeDetectHost(),
    cacheDir: path.resolve('/cache'),
    warn: () => {},
    settings: () => settings,
    songsFound: () => {},
  };
}

const auto: LocalSourceSettings = { stable: { mode: 'auto' }, lazer: { mode: 'auto' } };
const manualSongs: LocalSourceSettings = {
  stable: { mode: 'manual', path: root, songsPath: songs },
  lazer: { mode: 'off' },
};

describe('StableAdapter', () => {
  it('changes only the stable setting, and keeps the folders named by hand in every mode', () => {
    const adapter = new StableAdapter(context(auto));
    expect(adapter.configured(manualSongs, { mode: 'auto', path: '' })).toEqual({
      stable: { mode: 'auto', path: root, songsPath: songs },
      lazer: { mode: 'off' },
    });
    expect(adapter.configured(auto, { mode: 'manual', path: root, songsPath: songs })).toEqual({
      stable: { mode: 'manual', path: root, songsPath: songs },
      lazer: { mode: 'auto' },
    });
    expect(adapter.configured(auto, { mode: 'manual', path: root, songsPath: null })).toEqual({
      stable: { mode: 'manual', path: root },
      lazer: { mode: 'auto' },
    });
  });

  it('reads and guards the Songs folder the user picked', () => {
    const adapter = new StableAdapter(context(manualSongs));
    expect(adapter.readFolders(root)).toEqual([root, songs]);
    expect(adapter.statusDetails()).toEqual({ songsPath: songs });
  });

  it('reads Songs in the stable folder otherwise', () => {
    const adapter = new StableAdapter(context(auto));
    expect(adapter.readFolders(root)).toEqual([root, path.join(root, 'Songs')]);
    expect(adapter.statusDetails()).toEqual({ songsPath: null });
    expect(adapter.items).toBeNull();
  });
});

describe('LazerAdapter', () => {
  const options = { helper: null, retryMs: 0 };

  it('changes only the lazer setting, with the fields its mode uses', () => {
    const adapter = new LazerAdapter(context(auto), options);
    expect(
      adapter.configured(manualSongs, { mode: 'manual', path: root, songsPath: songs }),
    ).toEqual({ stable: manualSongs.stable, lazer: { mode: 'manual', path: root } });
    expect(adapter.configured(manualSongs, { mode: 'auto', path: '' })).toEqual({
      stable: manualSongs.stable,
      lazer: { mode: 'auto' },
    });
  });

  it('reads only its data folder and adds nothing to the status', () => {
    const adapter = new LazerAdapter(context(auto), options);
    expect(adapter.readFolders(root)).toEqual([root]);
    expect(adapter.statusDetails()).toEqual({});
    expect(adapter.items).toBeNull();
  });
});
