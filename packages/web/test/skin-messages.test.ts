import { describe, expect, it } from 'vitest';
import {
  awayMessage,
  backMessage,
  exportQuestion,
  goneMessage,
  replacementLabel,
} from '../src/project/skin-messages.ts';
import type { AwaySkin } from '../src/project/skin-messages.ts';
import type { SkinReplacement } from '../src/project/skin-replacement.ts';

const NO_ICONS = { clips: 0, thumbnail: false, newCards: false };
const CLIPS: SkinReplacement = { changes: {}, skinClips: 3, icons: NO_ICONS };
const ICONS: SkinReplacement = {
  changes: {},
  skinClips: 0,
  icons: { clips: 2, thumbnail: true, newCards: false },
};
const BOTH: SkinReplacement = { ...ICONS, skinClips: 1 };

const away = (id: string, name: string | null, reason: AwaySkin['reason']): AwaySkin => ({
  id,
  name,
  reason,
});

describe('what is said of skins that cannot be read now', () => {
  it('names the skin, why it is not read, what is used meanwhile and what brings it back', () => {
    expect(awayMessage([away('stable:Mine', 'Mine', 'unreadable')], CLIPS, 'Clean')).toBe(
      'The skin “Mine” is in a folder of osu! stable that cannot be read now. The video uses Clean meanwhile; the project keeps your choice, which comes back with the folder.',
    );
    expect(awayMessage([away('lazer:1', 'Far', 'off')], ICONS, 'Clean')).toBe(
      'The skin “Far” belongs to osu! lazer, which is off in Settings › osu! folders. The video uses text badges for the mod icons meanwhile; the project keeps your choice, which comes back when you turn osu! lazer on.',
    );
    expect(awayMessage([away('lazer:1', 'Far', 'reading')], BOTH, 'Clean')).toBe(
      'The skin “Far” belongs to osu! lazer, which is still being read. The video uses Clean and text badges for the mod icons meanwhile; the project keeps your choice, which comes back when it has been read.',
    );
  });

  it('counts the skins when a name is not known, and joins the names otherwise', () => {
    const two = [away('stable:A', 'A', 'off'), away('stable:B', 'B', 'off')];
    expect(awayMessage(two, CLIPS, 'Clean')).toMatch(
      /^The skins “A” and “B” belong to osu! stable/,
    );
    expect(awayMessage([away('lazer:1', null, 'off')], CLIPS, 'Clean')).toMatch(
      /^A skin of this project belongs to osu! lazer/,
    );
    expect(awayMessage([two[0]!, away('stable:C', null, 'off')], CLIPS, 'Clean')).toMatch(
      /^2 skins of this project belong to/,
    );
    expect(awayMessage([away('imported:x', 'X', 'unreadable')], CLIPS, 'Clean')).toMatch(
      /in a folder of the library that cannot be read now/,
    );
  });

  it('asks before an export', () => {
    expect(exportQuestion([away('stable:Mine', 'Mine', 'off')], CLIPS, 'Clean')).toBe(
      'The skin “Mine” cannot be read now. This video would use Clean instead. The project keeps your choice.',
    );
  });

  it('says that a skin is back', () => {
    expect(backMessage([{ id: 'stable:Mine', name: 'Mine' }])).toBe(
      'The skin “Mine” can be read again and is shown.',
    );
  });
});

describe('what is said of skins that are gone', () => {
  it('says what changed and that Undo brings it back', () => {
    expect(goneMessage([{ id: 'imported:x', name: null }], CLIPS, 'Clean')).toBe(
      'A skin of this project is no longer in the library: the clips that used it now have Clean. Undo brings your choice back.',
    );
    expect(goneMessage([{ id: 'imported:x', name: 'X' }], BOTH, 'Clean')).toBe(
      'The skin “X” is no longer in the library: the clip that used it now has Clean, and the mod icons of 2 clips and the thumbnail are text badges again. Undo brings your choice back.',
    );
  });

  it('names the step of the history', () => {
    expect(replacementLabel(BOTH, 'Clean')).toBe('Skin not found: using Clean');
    expect(replacementLabel(ICONS, 'Clean')).toBe('Mod icons back to text badges');
    const one = { ...ICONS, icons: { ...NO_ICONS, clips: 1 } };
    expect(replacementLabel(one, 'Clean')).toBe('Mod icons of a clip back to text badges');
  });
});
