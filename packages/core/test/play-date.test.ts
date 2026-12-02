/**
 * The date of a play is written in the zone of the export job in every text: the file name, the
 * cards' text, the thumbnail and the title, so that a video never carries two dates.
 */
import { describe, expect, it } from 'vitest';
import type { ReplayInfo } from '../src/api-library.ts';
import { playFileNameValues } from '../src/export/play-file-name.ts';
import { sceneText } from '../src/scenes/scene-data.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';

// 23:30 UTC on the 12th: already the 13th two hours east of UTC.
const LATE = Date.UTC(2026, 9, 12, 23, 30);
const DIFFICULTY = { artist: 'A', title: 'T', version: 'V' };
const replay = {
  timestamp: LATE,
  mods: [],
  playerName: 'P',
  client: 'lazer',
  accuracy: 0.98,
  counts: { n300: 1, n100: 0, n50: 0, miss: 0 },
} as unknown as ReplayInfo;

describe('the date of a play', () => {
  it('is written in the zone of the job in the file name', () => {
    const at = (utcOffset: number | null) =>
      playFileNameValues(DIFFICULTY, { replay, utcOffset }).date;
    expect(at(0)).toBe('2026-10-12');
    expect(at(120)).toBe('2026-10-13');
    expect(at(-720)).toBe('2026-10-12');
    const auto = playFileNameValues(DIFFICULTY, { autoMods: [], now: LATE, utcOffset: 120 });
    expect(auto.date).toBe('2026-10-13');
  });

  it('is written in the same zone in the cards’ text', () => {
    const scene = sampleSceneData({ online: true, failed: false });
    const at = (utcOffset: number | null) =>
      sceneText(
        { ...scene, player: { ...scene.player, playedAt: LATE, utcOffset } },
        'player.playedAt',
      );
    expect(at(0)).toBe('2026-10-12');
    expect(at(120)).toBe('2026-10-13');
    // Without a zone it is the local date, as before.
    expect(at(null)).toBe(at(-new Date(LATE).getTimezoneOffset()));
  });
});
