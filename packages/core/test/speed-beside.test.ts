/**
 * Which styles write a speed of its own beside the mods: there a skin's icon hides nothing, so a
 * mod at such a speed keeps it.
 */
import { describe, expect, it } from 'vitest';
import { writesSpeedBeside } from '../src/style-packs/builtin/speed-beside.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { BUILTIN_THEMES, DIRECTOR_THEME } from '../src/theme/theme.ts';
import { lookOfPack } from '../../../test-support/look-of-pack.ts';
import { frameIn, stateInputs } from './set-pack-states.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

const LOOKS = ['arc', 'block', 'hairline', 'arcade', 'riso', 'visor', 'facet'];
const each = (name: (look: string) => string): string[] => LOOKS.map(name);

/** The styles that write the speed themselves, whatever the mods they draw are. */
const BESIDE = [
  ...each((look) => `builtin:mods.${look}`),
  ...each((look) => `builtin:leaderboard.${look}`),
  ...each((look) => `builtin:leaderboard.${look}-chase`),
  ...each((look) => `builtin:playerInfo.${look}-vertical`),
  'builtin:playerInfo.arc-pair',
  'builtin:playerInfo.arc-pair-vertical',
  'builtin:playerInfo.block-pair',
  'builtin:playerInfo.block-pair-vertical',
  'builtin:playerInfo.hairline-pair',
  'builtin:playerInfo.hairline-pair-vertical',
  'builtin:playerInfo.arcade-pair',
  'builtin:playerInfo.arcade-pair-vertical',
  'builtin:playerInfo.riso-pair',
  'builtin:playerInfo.riso-pair-vertical',
  'builtin:playerInfo.visor-pair',
  'builtin:playerInfo.visor-pair-vertical',
  'builtin:playerInfo.facet-pair',
  'builtin:playerInfo.facet-pair-vertical',
  'builtin:mapInfo.broadcast',
  'builtin:playerInfo.classic',
];

const listsMods = (manifest: StylePackManifest): boolean =>
  /play\.modList|leaderboard\.rowMods/u.test(JSON.stringify(manifest));

const DT: Item = { acronym: 'DT', icon: modIconRef('skin:a', 'DT'), 'icon.aspect': 1.3 };

function drawnIn(nodes: readonly FrameNode[]): { texts: string[]; images: number } {
  const texts: string[] = [];
  let images = 0;
  const walk = (node: FrameNode): void => {
    if (node.type === 'group') node.children.forEach(walk);
    else if (node.type === 'image' && node.id !== null && /-icon/u.test(node.id)) images++;
    else if (node.type === 'text' && node.text !== '') texts.push(node.text);
  };
  nodes.forEach(walk);
  return { texts, images };
}

/** The values of a play of DT at 1.15 with an icon, as the style's kind of list reads them. */
function valuesOf(manifest: StylePackManifest): Record<string, Value> {
  if (manifest.type !== 'leaderboard') {
    return {
      'play.modList': [DT],
      'play.hasModIcons': true,
      rate: 1.15,
      'rate.normal': 1.5,
      'player.globalRank': 1234,
    };
  }
  const rows = stateInputs(manifest, { name: 'normal' }).values['leaderboard.rows'] as Item[];
  return {
    'leaderboard.rows': rows.map((row, at) => ({
      ...row,
      mods: at === 0 ? 'DT' : '',
      speed: at === 0 ? 1.15 : null,
      modStart: at === 0 ? 0 : 1,
      modEnd: 1,
      hasModIcons: at === 0,
    })),
    'leaderboard.rowMods': [DT],
  };
}

describe('the styles that write the speed beside the mods', () => {
  it('are these of the built-in styles that list the mods of a play or of a row', () => {
    const listing = BUILTIN_PACKS.filter(({ manifest }) => listsMods(manifest));
    const beside = listing
      .map(({ manifest }) => manifest.id)
      .filter((id) => writesSpeedBeside(id, {}));
    expect(beside.sort()).toEqual([...BESIDE].sort());
    // The others write the speed nowhere, or as part of the mod.
    expect(listing.length).toBeGreaterThan(beside.length);
  });

  it.each(BESIDE)('%s draws the icon and the speed', (id) => {
    const { manifest } = BUILTIN_PACKS.find((pack) => pack.manifest.id === id)!;
    const look = lookOfPack(id);
    const theme = look === null ? DIRECTOR_THEME : BUILTIN_THEMES[themeIdOfLook(look)];
    const frame = frameIn(manifest, { name: 'speed', values: valuesOf(manifest) }, theme);
    const { texts, images } = drawnIn(frame);
    expect(images).toBeGreaterThan(0);
    expect(texts).toContain('1.15×');
    expect(texts).not.toContain('DT');
  });

  it('are not a Mods element with Speed off, nor a style that is not built in', () => {
    expect(writesSpeedBeside('builtin:mods.arc', { speed: true })).toBe(true);
    expect(writesSpeedBeside('builtin:mods.arc', { speed: false })).toBe(false);
    expect(writesSpeedBeside('imported:abc.mods', { speed: true })).toBe(false);
  });
});
