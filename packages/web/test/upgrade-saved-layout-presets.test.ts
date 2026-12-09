/**
 * Saved layout presets of the earlier format that use a style pack are upgraded by the page, with
 * the packs installed, and written back once; one whose pack is not installed is left as it is.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateStylePack } from '@ord/core';
import { upgradeSavedLayoutPresets } from '../src/layout-presets/upgrade-saved.ts';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';

// The files are read from outside the types: a clip's fields are what the test looks at by name.
// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

const fixture = (folder: string, name: string): Json =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL(`../../core/test/fixtures/${folder}/${name}`, import.meta.url)),
      'utf-8',
    ),
  ) as Json;

/** The sample leaderboard pack, with the order and size a pack that lists scores declares. */
function installPack(): void {
  const manifest = fixture('style-packs', 'follow-board.json');
  manifest.params.push(
    {
      key: 'order',
      kind: 'enum',
      label: 'Sort by',
      default: 'score',
      choices: [
        { value: 'pp', label: 'pp' },
        { value: 'score', label: 'Score' },
      ],
    },
    {
      key: 'boardSize',
      kind: 'enum',
      label: 'Leaderboard size',
      default: '100',
      choices: [
        { value: '50', label: '50' },
        { value: '100', label: '100' },
      ],
    },
  );
  const checked = validateStylePack(manifest, ['style.json']);
  if (!checked.ok) throw new Error('the sample pack is not sound');
  setInstalledPacks([
    { sha256: 'a'.repeat(64), manifest: checked.pack.manifest, needs: checked.pack.needs },
  ]);
}

const calls: { channel: string; request: Json }[] = [];
let failWrites = false;
vi.mock('../src/ipc.ts', () => ({
  call: (channel: string, request: Json) => {
    calls.push({ channel, request });
    if (channel === 'layoutPresets.pendingUpgrades') {
      return Promise.resolve([
        { id: 'pack', layoutPreset: fixture('v1-hand-made', 'layout-preset-style-pack.json') },
      ]);
    }
    if (channel === 'layoutPresets.writeUpgraded') {
      return failWrites ? Promise.reject(new Error('disk full')) : Promise.resolve(true);
    }
    return Promise.reject(new Error(`unexpected call: ${channel}`));
  },
}));

const writes = () => calls.filter((call) => call.channel === 'layoutPresets.writeUpgraded');

beforeEach(() => {
  calls.length = 0;
  failWrites = false;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  setInstalledPacks([]);
  vi.restoreAllMocks();
});

describe('upgrading the saved layout presets that use a style pack', () => {
  it('writes the preset upgraded by the installed pack', async () => {
    installPack();
    await upgradeSavedLayoutPresets();
    expect(writes()).toHaveLength(1);
    const { id, layoutPreset } = writes()[0]!.request as { id: string; layoutPreset: Json };
    expect(id).toBe('pack');
    expect(layoutPreset.version).toBe(2);
    const clips = (layoutPreset.parts.tracks.video as Json[]).flatMap((track) => track.clips ?? []);
    // The later leaderboard ranks as the first one, the pack's, asked: by pp.
    expect(clips.find((clip: Json) => clip.id === 'lb-second').options.order).toBe('pp');
  });

  it('writes nothing while the pack is not installed', async () => {
    await upgradeSavedLayoutPresets();
    expect(calls.map((call) => call.channel)).toEqual(['layoutPresets.pendingUpgrades']);
    // Installing the pack later upgrades the preset then.
    installPack();
    await upgradeSavedLayoutPresets();
    expect(writes()).toHaveLength(1);
  });

  it('goes on, and tries again at the next call, when the write fails', async () => {
    installPack();
    failWrites = true;
    await expect(upgradeSavedLayoutPresets()).resolves.toBeUndefined();
    expect(writes()).toHaveLength(1);
    failWrites = false;
    await upgradeSavedLayoutPresets();
    expect(writes()).toHaveLength(2);
  });
});
