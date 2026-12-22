/** The studio of a playback, opened: it says what a very long song takes with the studio's own copy of it. */
import { expect, it, vi } from 'vitest';
import { loadSong } from '../src/audio/long-song.ts';
import { mountStudio } from '../src/play/mount-studio.ts';
import type { StudioHost } from '../src/play/mount-studio.ts';
import type { StudioConfig } from '../src/studio/control/config.ts';
import { FakeBuffer, FakeContext } from './fake-audio.ts';

const made = vi.hoisted(() => ({ config: null as unknown }));
vi.mock('../src/studio/studio.ts', () => ({
  Studio: class {
    workspaces = { element: {} };
    constructor(_playerClock: unknown, config: unknown) {
      made.config = config;
    }
  },
}));
const showToast = vi.hoisted(() => vi.fn());
vi.mock('../src/ui/toast.ts', () => ({ showToast }));
vi.mock('../src/studio/preview/play-scenes.ts', () => ({
  PlayScenesCache: class {},
  loadPlayScenes: () => {},
}));
vi.mock('../src/play/test-hook.ts', () => ({ exposeScenesHook: () => {} }));
vi.mock('../src/project/mod-icon-repair.ts', () => ({ repairModIconSkinsAtOpen: async () => {} }));
vi.mock('../src/assets/beatmap-video-import.ts', () => ({ beatmapVideoFile: () => null }));

it('is told when the studio opens, not when it closes', async () => {
  const audio = Object.assign(new FakeContext(), {
    sampleRate: 48_000,
    decodeAudioData: async () => new FakeBuffer(2, 5400 * 48_000, 48_000),
  });
  await loadSong(
    audio,
    'ord://song',
    false,
    () => {},
    async () => new ArrayBuffer(16),
  );
  const bar = { insertBefore: () => {}, querySelector: () => null, prepend: () => {} };
  mountStudio({
    top: bar,
    panel: { insertControl: () => {}, onTime: () => {} },
    controller: {},
    timing: {},
    setup: { data: { audioUrl: 'ord://song', beatmap: { breaks: [] } }, range: {} },
    wake: () => {},
    onStudio: () => {},
    syncLook: () => {},
  } as unknown as StudioHost);
  const { onToggle } = made.config as StudioConfig;
  onToggle(false);
  expect(showToast).not.toHaveBeenCalled();
  onToggle(true);
  expect(showToast.mock.calls).toEqual([
    [
      'This song is 1 h 30 min long and takes about 3.9 GB of memory while the studio is open.',
      'warning',
      { inPage: true, durationMs: 8000 },
    ],
  ]);
});
