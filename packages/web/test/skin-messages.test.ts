import { describe, expect, it } from 'vitest';
import {
  awayMessage,
  backMessage,
  exportQuestion,
  goneMessage,
  replacementLabel,
} from '../src/project/skin-messages.ts';
import type { AwaySkin } from '../src/project/skin-messages.ts';
import type { SkinReplacement, SkinUses } from '../src/project/skin-replacement.ts';

const NO_ICONS = { clips: 0, thumbnail: false, newCards: false };
const CLIPS: SkinReplacement = { changes: {}, skinClips: 3, icons: NO_ICONS };
const ICONS: SkinReplacement = {
  changes: {},
  skinClips: 0,
  icons: { clips: 2, thumbnail: true, newCards: false },
};
const BOTH: SkinReplacement = { ...ICONS, skinClips: 1 };

const NONE = { skin: false, icons: false };
const USES: SkinUses = { video: NONE, offClips: NONE, thumbnail: false, newCards: false };
const IN_CLIPS: SkinUses = { ...USES, video: { skin: true, icons: false } };
const IN_ICONS: SkinUses = { ...USES, video: { skin: false, icons: true } };
const IN_BOTH: SkinUses = { ...USES, video: { skin: true, icons: true } };

const away = (id: string, name: string | null, reason: AwaySkin['reason']): AwaySkin => ({
  id,
  name,
  reason,
});

describe('what is said of skins that cannot be read now', () => {
  it('names the skin, why it is not read, what is used meanwhile and what brings it back', () => {
    expect(awayMessage([away('stable:Mine', 'Mine', 'unreadable')], IN_CLIPS, 'Clean')).toBe(
      'The skin “Mine” is in a folder of osu! stable that cannot be read now. The video uses Clean meanwhile; the project keeps your choice, which comes back with the folder.',
    );
    expect(awayMessage([away('lazer:1', 'Far', 'off')], IN_ICONS, 'Clean')).toBe(
      'The skin “Far” belongs to osu! lazer, which is off in Settings › osu! folders. The video uses text badges for the mod icons meanwhile; the project keeps your choice, which comes back when you turn osu! lazer on.',
    );
    expect(awayMessage([away('lazer:1', 'Far', 'reading')], IN_BOTH, 'Clean')).toBe(
      'The skin “Far” belongs to osu! lazer, which is still being read. The video uses Clean and text badges for the mod icons meanwhile; the project keeps your choice, which comes back when it has been read.',
    );
  });

  it('counts the skins when a name is not known, and joins the names otherwise', () => {
    const two = [away('stable:A', 'A', 'off'), away('stable:B', 'B', 'off')];
    expect(awayMessage(two, IN_CLIPS, 'Clean')).toMatch(
      /^The skins “A” and “B” belong to osu! stable/,
    );
    expect(awayMessage([away('lazer:1', null, 'off')], IN_CLIPS, 'Clean')).toMatch(
      /^A skin of this project belongs to osu! lazer/,
    );
    expect(awayMessage([two[0]!, away('stable:C', null, 'off')], IN_CLIPS, 'Clean')).toMatch(
      /^2 skins of this project belong to/,
    );
    expect(awayMessage([away('imported:x', 'X', 'unreadable')], IN_CLIPS, 'Clean')).toMatch(
      /in a folder of the library that cannot be read now/,
    );
  });

  it('names the folder of a skin of another installation than the one read now', () => {
    const elsewhere = { ...away('stable:Mine', 'Mine', 'elsewhere'), folder: 'E:\\osu!' };
    expect(awayMessage([elsewhere], IN_CLIPS, 'Clean')).toBe(
      'The skin “Mine” is in E:\\osu!, not in the osu! stable folder that is read now. The video uses Clean meanwhile; the project keeps your choice.',
    );
    const own = { ...away('imported:x', 'X', 'elsewhere'), folder: '/first' };
    expect(awayMessage([own], IN_CLIPS, 'Clean')).toMatch(
      /^The skin “X” is in \/first, not in the library folder that is read now\. /,
    );
    const unknown = { ...away('lazer:1', null, 'elsewhere'), folder: null };
    expect(awayMessage([unknown], IN_CLIPS, 'Clean')).toBe(
      'A skin of this project is not in the osu! lazer folder that is read now. The video uses Clean meanwhile; the project keeps your choice.',
    );
  });

  it.each<[string, Partial<SkinUses>, string]>([
    ['the thumbnail', { thumbnail: true }, 'The thumbnail uses text badges for the mod icons'],
    [
      'the look of new cards',
      { newCards: true },
      'The cards added later use text badges for the mod icons',
    ],
    [
      'the thumbnail and new cards',
      { thumbnail: true, newCards: true },
      'The thumbnail and the cards added later use text badges for the mod icons',
    ],
    [
      'clips and the thumbnail',
      { video: IN_CLIPS.video, thumbnail: true },
      'The video uses Clean, and the thumbnail uses text badges for the mod icons',
    ],
    [
      'clips, mod icons and the thumbnail',
      { video: IN_BOTH.video, thumbnail: true },
      'The video uses Clean and text badges for the mod icons, and the thumbnail uses text badges too',
    ],
    [
      'mod icons and the thumbnail',
      { video: IN_ICONS.video, thumbnail: true },
      'The video and the thumbnail use text badges for the mod icons',
    ],
    [
      'clips that are off',
      { offClips: IN_BOTH.video },
      'The clips that are off use Clean and text badges for the mod icons',
    ],
  ])('says what is drawn otherwise when it is %s', (_what, uses, users) => {
    const said = awayMessage([away('stable:A', 'A', 'off')], { ...USES, ...uses }, 'Clean');
    expect(said).toContain(` osu! folders. ${users} meanwhile; the project keeps`);
  });

  it('asks before an export', () => {
    expect(exportQuestion([away('stable:Mine', 'Mine', 'off')], IN_CLIPS.video, 'Clean')).toBe(
      'The skin “Mine” cannot be read now. This video would use Clean instead. The project keeps your choice.',
    );
    expect(
      exportQuestion([away('stable:Mine', 'Mine', 'off')], IN_ICONS.video, 'Clean', 'thumbnail'),
    ).toBe(
      'The skin “Mine” cannot be read now. This thumbnail would use text badges for the mod icons instead. The project keeps your choice.',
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
