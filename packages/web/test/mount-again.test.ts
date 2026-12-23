import { describe, expect, it } from 'vitest';
import { mountAgain } from '../src/play/mount-again.ts';
import { LOAD_LOOK } from './project-fixtures.ts';

const SKIN = { skinId: 'imported:other' };
const DT = { autoMods: [{ acronym: 'DT' }] };

describe('a playback whose project changes', () => {
  it.each([
    ['nothing', 'horizontal', {}, 'keep', 'keep'],
    ['nothing, before a frame is drawn', null, {}, 'keep', 'keep'],
    ['the skin', 'horizontal', SKIN, 'now', 'later'],
    ['the skin, before a frame is drawn', null, SKIN, 'now', 'later'],
    ['Auto’s mods', 'horizontal', DT, 'now', 'now'],
    ['the intro skip', 'horizontal', { skipIntro: !LOAD_LOOK.skipIntro }, 'now', 'now'],
    [
      'the beatmap’s skin',
      'horizontal',
      { ignoreBeatmapSkin: !LOAD_LOOK.ignoreBeatmapSkin },
      'now',
      'now',
    ],
    [
      'the beatmap’s colours',
      'horizontal',
      { ignoreBeatmapColours: !LOAD_LOOK.ignoreBeatmapColours },
      'now',
      'now',
    ],
    ['the skin and Auto’s mods', 'horizontal', { ...SKIN, ...DT }, 'now', 'now'],
    ['the shape', 'vertical', {}, 'now', 'now'],
    ['the shape and the skin', 'vertical', SKIN, 'now', 'now'],
  ] as const)('in %s', (_, frame, change, free, held) => {
    const mounted = { frame, look: LOAD_LOOK };
    const wanted = { ...LOAD_LOOK, ...change };
    expect(mountAgain(mounted, 'horizontal', wanted, false)).toBe(free);
    expect(mountAgain(mounted, 'horizontal', wanted, true)).toBe(held);
  });
});
