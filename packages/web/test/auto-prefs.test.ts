/**
 * Auto's settings changed in two places at once: the player changes what it changed, and keeps
 * the default cursor the settings chose meanwhile.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_AUTO_SETTINGS, mergeAutoChange } from '../src/prefs/prefs.ts';
import type { AutoSettings } from '../src/prefs/prefs.ts';

const withStyle = (auto: AutoSettings, style: AutoSettings['cursor']['style']): AutoSettings => ({
  ...auto,
  cursor: { ...auto.cursor, style },
});

describe('merging the player’s change of Auto’s settings', () => {
  const opened = withStyle(DEFAULT_AUTO_SETTINGS, 'natural');

  it('keeps the default cursor chosen in the settings while the player was open', () => {
    const fromSettings = withStyle(opened, 'dancer');
    const fromPlayer: AutoSettings = {
      ...opened,
      cursor: { ...opened.cursor, seed: opened.cursor.seed + 1 },
    };
    const merged = mergeAutoChange(fromSettings, opened, fromPlayer);
    expect(merged.cursor.style).toBe('dancer');
    expect(merged.cursor.seed).toBe(opened.cursor.seed + 1);
  });

  it('takes the player’s own choice of cursor', () => {
    const fromSettings = withStyle(opened, 'dancer');
    const merged = mergeAutoChange(fromSettings, opened, withStyle(opened, 'lazer'));
    expect(merged.cursor.style).toBe('lazer');
  });

  it('changes nothing when the player changed nothing', () => {
    const fromSettings = withStyle(opened, 'dancer');
    expect(mergeAutoChange(fromSettings, opened, opened)).toEqual(fromSettings);
  });
});
