import { describe, expect, it } from 'vitest';
import { SKIN_VERSION_LATEST, defaultSkinIni, parseSkinIni } from '../src/skin/skin-ini.ts';
import {
  LOCAL_FILES,
  describeWithLocalData,
  localPath,
  realSkinExpectation,
} from '../../../test-support/local-data.ts';
import { readZipTextEntries } from './zip-reader.ts';

describe('parseSkinIni', () => {
  it('returns stable defaults for an empty file, with version 1.0', () => {
    const ini = parseSkinIni('');
    expect(ini).toEqual({
      general: {
        name: '',
        author: '',
        version: 1,
        animationFramerate: -1,
        cursorCentre: true,
        cursorExpand: true,
        cursorRotate: true,
        cursorTrailRotate: true,
        hitCircleOverlayAboveNumber: true,
        sliderBallFlip: true,
        allowSliderBallTint: false,
        layeredHitSounds: true,
        spinnerFadePlayfield: false,
        spinnerFrequencyModulate: true,
      },
      colours: {
        combo: [
          { r: 255, g: 192, b: 0 },
          { r: 0, g: 202, b: 0 },
          { r: 18, g: 124, b: 255 },
          { r: 242, g: 24, b: 57 },
        ],
        sliderBorder: { r: 255, g: 255, b: 255 },
        sliderTrackOverride: null,
        sliderBall: { r: 2, g: 170, b: 255 },
        spinnerBackground: { r: 100, g: 100, b: 100 },
        inputOverlayText: { r: 0, g: 0, b: 0 },
      },
      fonts: {
        hitCirclePrefix: 'default',
        hitCircleOverlap: -2,
        scorePrefix: 'score',
        scoreOverlap: 0,
        comboPrefix: 'score',
        comboOverlap: 0,
      },
    });
  });

  it('treats a missing skin.ini as the latest version', () => {
    const ini = defaultSkinIni();
    expect(ini.general.version).toBe(SKIN_VERSION_LATEST);
    expect({ ...ini, general: { ...ini.general, version: 1 } }).toEqual(parseSkinIni(''));
  });

  it('parses general settings, including "latest" and both overlay spellings', () => {
    const ini = parseSkinIni(
      [
        '﻿[General]',
        'Name: My Skin',
        'Author: https://example.com/me',
        'Version: latest',
        'AnimationFramerate: 30',
        'CursorCentre: 0',
        'CursorExpand: 0 // trailing comment',
        'CursorRotate: 0',
        'CursorTrailRotate: 0',
        'HitCircleOverlayAboveNumber: 0',
        'SliderBallFlip: 0',
        'AllowSliderBallTint: 1',
        'LayeredHitSounds: 0',
        'SpinnerFadePlayfield: 1',
        'SpinnerFrequencyModulate: 0',
      ].join('\r\n'),
    );
    expect(ini.general).toEqual({
      name: 'My Skin',
      author: 'https://example.com/me',
      version: SKIN_VERSION_LATEST,
      animationFramerate: 30,
      cursorCentre: false,
      cursorExpand: false,
      cursorRotate: false,
      cursorTrailRotate: false,
      hitCircleOverlayAboveNumber: false,
      sliderBallFlip: false,
      allowSliderBallTint: true,
      layeredHitSounds: false,
      spinnerFadePlayfield: true,
      spinnerFrequencyModulate: false,
    });

    expect(parseSkinIni('[General]\nVersion: 2.5').general.version).toBe(2.5);
    expect(
      parseSkinIni('[General]\nHitCircleOverlayAboveNumer: 0').general.hitCircleOverlayAboveNumber,
    ).toBe(false);
  });

  it('uses only the combo colours the skin defines, in index order', () => {
    const ini = parseSkinIni(
      '[Colours]\nCombo3: 3,3,3\nCombo1: 1,1,1\n//Combo2: 2,2,2\nCombo9: 9,9,9\nSliderBall: 5,6,7\nSpinnerBackground: 8,9,10\nInputOverlayText: 255,255,255\n',
    );
    expect(ini.colours.combo).toEqual([
      { r: 1, g: 1, b: 1 },
      { r: 3, g: 3, b: 3 },
    ]);
    expect(ini.colours.sliderBall).toEqual({ r: 5, g: 6, b: 7 });
    expect(ini.colours.spinnerBackground).toEqual({ r: 8, g: 9, b: 10 });
    expect(ini.colours.inputOverlayText).toEqual({ r: 255, g: 255, b: 255 });
  });

  it('converts backslashes in font prefixes and ignores other sections', () => {
    const ini = parseSkinIni(
      [
        '[Fonts]',
        'HitCirclePrefix: fonts\\hit\\default',
        'HitCircleOverlap: 3',
        'ScorePrefix: num\\berlin',
        'ScoreOverlap: -1',
        'ComboPrefix: combo',
        'ComboOverlap: 4',
        '[Mania]',
        'Keys: 4',
        'ScorePrefix: wrong',
        '[CatchTheBeat]',
        'HyperDash: 255,0,0',
      ].join('\n'),
    );
    expect(ini.fonts).toEqual({
      hitCirclePrefix: 'fonts/hit/default',
      hitCircleOverlap: 3,
      scorePrefix: 'num/berlin',
      scoreOverlap: -1,
      comboPrefix: 'combo',
      comboOverlap: 4,
    });
  });
});

describeWithLocalData(
  'parseSkinIni: the local real skin (local data)',
  [LOCAL_FILES.realSkinOsk],
  () => {
    it('parses the real skin.ini', async () => {
      const files = await readZipTextEntries(
        localPath(LOCAL_FILES.realSkinOsk),
        (name) => name.toLowerCase() === 'skin.ini',
      );
      expect(files.size).toBe(1);
      const ini = parseSkinIni([...files.values()][0]!);
      const expected = realSkinExpectation('realSkinOsk');

      expect(ini.general).toEqual({
        name: expected.name,
        author: expected.author,
        version: 2.4,
        animationFramerate: -1,
        cursorCentre: true,
        cursorExpand: false,
        cursorRotate: false,
        cursorTrailRotate: false,
        hitCircleOverlayAboveNumber: true,
        sliderBallFlip: true,
        allowSliderBallTint: true,
        layeredHitSounds: true,
        spinnerFadePlayfield: false,
        spinnerFrequencyModulate: true,
      });
      expect(ini.colours.combo).toEqual([
        { r: 26, g: 116, b: 242 },
        { r: 164, g: 32, b: 240 },
        { r: 37, g: 185, b: 239 },
        { r: 23, g: 209, b: 116 },
        { r: 255, g: 75, b: 255 },
      ]);
      expect(ini.colours.sliderBorder).toEqual({ r: 120, g: 120, b: 120 });
      expect(ini.colours.sliderTrackOverride).toEqual({ r: 3, g: 3, b: 12 });
      expect(ini.fonts).toEqual({
        hitCirclePrefix: 'default',
        hitCircleOverlap: 6,
        scorePrefix: 'num/berlin',
        scoreOverlap: 0,
        comboPrefix: 'num/berlin',
        comboOverlap: 5,
      });
    });
  },
);
