import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultSkinIni, fileIndexKey, lookupFile, parseSkinIni } from '@ord/core';
import type { BeatmapSetManifest, FileIndex, SkinManifest } from '@ord/core';
import { beatmapSetFileUrl, beatmapSetFileUrlByName, skinFileUrl } from '../src/library/files.ts';
import { fontGlyphImages } from '../src/render/skin-textures.ts';
import { createSkinResolver, loadSkinManifests } from '../src/skin/index.ts';

/**
 * Builds a manifest the way the server does: NFC + lower-cased key -> actual
 * path. A bare `id` names an imported skin (`imported:<id>`).
 */
function manifest(id: string, paths: string[], iniText?: string): SkinManifest {
  const files: FileIndex = {};
  for (const path of paths) files[path.normalize('NFC').toLowerCase()] = path;
  const ini = iniText === undefined ? defaultSkinIni() : parseSkinIni(iniText);
  return { id: id.includes(':') ? id : `imported:${id}`, files, ini };
}

function range(count: number, from = 0): number[] {
  return Array.from({ length: count }, (_, i) => from + i);
}

/** The fallback skin is a built-in one. */
const DEFAULT_ID = 'builtin:clean';
const DEFAULT_URL = 'ord://builtin/skins/clean';

/** A skin's files with names in mixed case, as real skins have them. */
const DEFAULT_SKIN = manifest(
  DEFAULT_ID,
  [
    'Skin.ini',
    'Go.png',
    'FailSound.wav',
    'approachcircle.png',
    'hitcircle.png',
    'hitcircleoverlay.png',
    'cursor.png',
    ...range(10).map((i) => `default-${i}.png`),
    ...range(10).map((i) => `num/berlin-${i}.png`),
    'num/berlin-comma.png',
    'num/berlin-dot.png',
    'num/berlin-percent.png',
    ...range(10).map((i) => `score-${i}.png`),
    ...range(10).map((i) => `score-${i}@2x.png`),
    // followpoint-10 is missing: the animation has 10 frames.
    ...range(10).map((i) => `followpoint-${i}.png`),
    ...range(13, 11).map((i) => `followpoint-${i}.png`),
    'hit0.png',
    'hit100.png',
    'hit300.png',
    'hit300@2x.png',
    'hit300-0.png',
    'hit300-1.png',
    'sliderb0.png',
    'sliderb0@2x.png',
    'sliderfollowcircle.png',
    'sliderfollowcircle@2x.png',
    'sliderendcircle.png',
    'sliderstartcircleoverlay.png',
    'reversearrow.png',
    'reversearrow@2x.png',
    'spinner-background.png',
    'spinner-circle.png',
    'spinner-bottom.png',
    'spinner-top.png',
    'spinner-middle.png',
    'spinner-middle2.png',
    'spinner-middle2@2x.png',
    'play-skip.png',
    'play-skip@2x.png',
    'ranking-SH.PNG',
    'ranking-SH@2x.png',
    'menu-background.jpg',
    'playfield.jpg',
    'playfield@2x.jpg',
    'combobreak.mp3',
    'combobreak.wav',
    'applause.mp3',
    'spinnerbonus.wav',
    'normal-hitnormal.wav',
    'soft-hitnormal.wav',
    'drum-hitnormal.wav',
    'hitsound/soft-hitfinish.wav',
  ],
  [
    '[General]',
    'Name: Test Skin',
    'Author: Some Author + Helper + Various',
    'Version: 2.4',
    'HitCircleOverlayAboveNumer: 1',
    '[Fonts]',
    'HitCirclePrefix: default',
    'HitCircleOverlap: 6',
    'ScorePrefix: num\\berlin',
    'ComboPrefix: num\\berlin',
    'ComboOverlap: 5',
  ].join('\r\n'),
);

describe('ord:// URL builders', () => {
  it('encodes ids and paths per segment', () => {
    expect(skinFileUrl('imported:my skin', 'sb/a b#1?.png')).toBe(
      'ord://imported/skins/my%20skin/sb/a%20b%231%3F.png',
    );
    expect(skinFileUrl(DEFAULT_ID, 'num/berlin-0.png')).toBe(`${DEFAULT_URL}/num/berlin-0.png`);
    expect(
      beatmapSetFileUrl(
        'imported:100 Sample Artist - Sample Title',
        "Sample Artist - Sample Title (Sample Mapper) [Sample's Hard].osu",
      ),
    ).toBe(
      "ord://imported/songs/100%20Sample%20Artist%20-%20Sample%20Title/Sample%20Artist%20-%20Sample%20Title%20(Sample%20Mapper)%20%5BSample's%20Hard%5D.osu",
    );
    expect(beatmapSetFileUrl('imported:譜面 100%', '音樂/曲.mp3')).toBe(
      'ord://imported/songs/%E8%AD%9C%E9%9D%A2%20100%25/%E9%9F%B3%E6%A8%82/%E6%9B%B2.mp3',
    );
  });

  it('looks names up case-insensitively through the index', () => {
    const files: FileIndex = { 'audio.mp3': 'Audio.MP3', 'sb/bg.png': 'SB/bg.png' };
    expect(fileIndexKey('.\\SB\\BG.png')).toBe('sb/bg.png');
    expect(lookupFile(files, 'AUDIO.mp3')).toBe('Audio.MP3');
    expect(lookupFile(files, 'SB\\BG.PNG')).toBe('SB/bg.png');
    expect(lookupFile(files, 'missing.mp3')).toBeNull();
    // Inherited properties are not files.
    expect(lookupFile(files, 'constructor')).toBeNull();
    expect(lookupFile(files, '__proto__')).toBeNull();

    // Non-ASCII names: the index keys are NFC, and a decomposed (NFD)
    // reference in another case still finds the file.
    const accented: FileIndex = {
      'caf\u00e9/hitcircle.png': 'Cafe\u0301/HitCircle.png',
      '\u00e4rger.wav': '\u00c4rger.wav',
    };
    expect(fileIndexKey('CAFE\u0301\\HITCIRCLE.PNG')).toBe('caf\u00e9/hitcircle.png');
    expect(lookupFile(accented, 'CAFE\u0301/HitCircle.PNG')).toBe('Cafe\u0301/HitCircle.png');
    expect(lookupFile(accented, 'A\u0308RGER.WAV')).toBe('\u00c4rger.wav');
    expect(lookupFile(accented, '\u00c4rger.wav')).toBe('\u00c4rger.wav');

    expect(beatmapSetFileUrlByName({ id: 'imported:a b', files }, 'audio.MP3')).toBe(
      'ord://imported/songs/a%20b/Audio.MP3',
    );
    expect(beatmapSetFileUrlByName({ id: 'imported:a b', files }, 'nope.mp3')).toBeNull();
  });
});

describe('createSkinResolver with the default skin alone', () => {
  const skin = createSkinResolver(DEFAULT_SKIN, null);

  it('exposes the parsed skin.ini', () => {
    expect(skin.ini.general.name).toBe('Test Skin');
    expect(skin.ini.fonts.scorePrefix).toBe('num/berlin');
    expect(skin.ini.general.hitCircleOverlayAboveNumber).toBe(true);
  });

  it('prefers @2x and reports the scale', () => {
    expect(skin.image('hit300')).toEqual({
      url: `${DEFAULT_URL}/hit300%402x.png`,
      scale: 2,
      source: 'skin',
    });
    expect(skin.image('hitcircle')).toEqual({
      url: `${DEFAULT_URL}/hitcircle.png`,
      scale: 1,
      source: 'skin',
    });
    expect(skin.image('nothing')).toBeNull();
  });

  it('matches names case-insensitively and returns the actual file name', () => {
    expect(skin.image('go')).toEqual({ url: `${DEFAULT_URL}/Go.png`, scale: 1, source: 'skin' });
    expect(skin.image('GO')).toEqual({ url: `${DEFAULT_URL}/Go.png`, scale: 1, source: 'skin' });
    expect(skin.image('ranking-sh')?.url).toBe(`${DEFAULT_URL}/ranking-SH%402x.png`);
    expect(skin.sample('failsound')).toBe(`${DEFAULT_URL}/FailSound.wav`);
  });

  it('resolves font glyphs from the ini prefix', () => {
    const prefix = skin.ini.fonts.scorePrefix;
    expect(skin.image(`${prefix}-0`)).toEqual({
      url: `${DEFAULT_URL}/num/berlin-0.png`,
      scale: 1,
      source: 'skin',
    });
    expect(skin.image(`${prefix}-percent`)?.url).toBe(`${DEFAULT_URL}/num/berlin-percent.png`);
    expect(skin.image('num\\berlin-9')?.url).toBe(`${DEFAULT_URL}/num/berlin-9.png`);
    expect(skin.image(`${skin.ini.fonts.hitCirclePrefix}-3`)?.url).toBe(
      `${DEFAULT_URL}/default-3.png`,
    );
  });

  it('reads animation frames up to the first gap', () => {
    const frames = skin.animation('followpoint');
    expect(frames).toHaveLength(10);
    expect(frames[0]).toEqual({
      url: `${DEFAULT_URL}/followpoint-0.png`,
      scale: 1,
      source: 'skin',
    });
    expect(frames[9]?.url).toBe(`${DEFAULT_URL}/followpoint-9.png`);
  });

  it('prefers animation frames over the static image', () => {
    expect(skin.animation('hit300')).toEqual([
      { url: `${DEFAULT_URL}/hit300-0.png`, scale: 1, source: 'skin' },
      { url: `${DEFAULT_URL}/hit300-1.png`, scale: 1, source: 'skin' },
    ]);
    // image() is the static lookup.
    expect(skin.image('hit300')?.scale).toBe(2);
  });

  it('falls back to the static image as a single frame', () => {
    expect(skin.animation('hit100')).toEqual([
      { url: `${DEFAULT_URL}/hit100.png`, scale: 1, source: 'skin' },
    ]);
    expect(skin.animation('play-skip')).toEqual([
      { url: `${DEFAULT_URL}/play-skip%402x.png`, scale: 2, source: 'skin' },
    ]);
    expect(skin.animation('nothing')).toEqual([]);
  });

  it('uses the slider ball naming without a separator', () => {
    expect(skin.animation('sliderb', '')).toEqual([
      { url: `${DEFAULT_URL}/sliderb0%402x.png`, scale: 2, source: 'skin' },
    ]);
    // With the default separator there is no "sliderb-0" and no static "sliderb".
    expect(skin.animation('sliderb')).toEqual([]);
  });

  it('names the source of each element', () => {
    expect(skin.image('spinner-background')?.source).toBe('skin');
    expect(skin.image('sliderendcircle')?.source).toBe('skin');
    expect(skin.image('sliderstartcircle')).toBeNull();
    expect(skin.animation('sliderstartcircleoverlay')[0]?.source).toBe('skin');
  });

  it('accepts jpg only for backgrounds', () => {
    expect(skin.image('menu-background')?.url).toBe(`${DEFAULT_URL}/menu-background.jpg`);
    expect(skin.image('playfield')).toEqual({
      url: `${DEFAULT_URL}/playfield%402x.jpg`,
      scale: 2,
      source: 'skin',
    });
    const odd = createSkinResolver(manifest('odd', ['hitcircle.jpg', 'hitcircle.gif']), null);
    expect(odd.image('hitcircle')).toBeNull();
  });

  it('resolves samples by extension order wav, mp3, ogg', () => {
    expect(skin.sample('combobreak')).toBe(`${DEFAULT_URL}/combobreak.wav`);
    expect(skin.sample('applause')).toBe(`${DEFAULT_URL}/applause.mp3`);
    expect(skin.sample('spinnerspin')).toBeNull();
    // Files in sub-folders are only found by their full name.
    expect(skin.sample('soft-hitfinish')).toBeNull();
    expect(skin.sample('hitsound/soft-hitfinish')).toBe(
      `${DEFAULT_URL}/hitsound/soft-hitfinish.wav`,
    );
    // osu!lazer's order: an mp3 wins over an ogg of the same name, a wav over both.
    const both = createSkinResolver(
      manifest('s', ['a.ogg', 'a.mp3', 'b.MP3', 'c.ogg', 'c.wav', 'd.ogg']),
      null,
    );
    expect(both.sample('a')).toBe('ord://imported/skins/s/a.mp3');
    expect(both.sample('b')).toBe('ord://imported/skins/s/b.MP3');
    expect(both.sample('c')).toBe('ord://imported/skins/s/c.wav');
    expect(both.sample('d')).toBe('ord://imported/skins/s/d.ogg');
  });

  it('ignores inherited property names', () => {
    expect(skin.image('constructor')).toBeNull();
    expect(skin.sample('tostring')).toBeNull();
    expect(skin.animation('hasownproperty')).toEqual([]);
  });

  it('returns the same objects on repeated lookups', () => {
    expect(skin.image('hitcircle')).toBe(skin.image('hitcircle'));
    expect(skin.animation('followpoint')).toBe(skin.animation('followpoint'));
    expect(Object.isFrozen(skin.animation('followpoint'))).toBe(true);
  });
});

describe('createSkinResolver with a selected skin and the default skin', () => {
  const selected = manifest(
    'My Skin [v2]',
    [
      'skin.ini',
      'HitCircle.png',
      'cursor@2x.png',
      // Static only, while the default skin has an animation.
      'followpoint.png',
      // Mixed resolutions inside one animation; frame 3 is missing.
      'hit100-0.png',
      'hit100-0@2x.png',
      'hit100-1.png',
      'hit100-2@2x.png',
      'hit100-4.png',
      'sliderb0.png',
      'sliderb1.png',
      'sliderb2.png',
      'spinner-circle.png',
      'combobreak.ogg',
    ],
    '[General]\nName: Mine\nLayeredHitSounds: 0\n[Fonts]\nScorePrefix: fonts\\big',
  );
  const selectedUrl = 'ord://imported/skins/My%20Skin%20%5Bv2%5D';
  const skin = createSkinResolver(selected, DEFAULT_SKIN);

  it('uses the selected skin ini, never the default one', () => {
    expect(skin.ini.general.name).toBe('Mine');
    expect(skin.ini.general.layeredHitSounds).toBe(false);
    expect(skin.ini.fonts.scorePrefix).toBe('fonts/big');
  });

  it('takes the selected skin first, in any resolution', () => {
    // The selected skin's normal file wins over nothing; its @2x wins over the default's normal.
    expect(skin.image('hitcircle')).toEqual({
      url: `${selectedUrl}/HitCircle.png`,
      scale: 1,
      source: 'skin',
    });
    expect(skin.image('cursor')).toEqual({
      url: `${selectedUrl}/cursor%402x.png`,
      scale: 2,
      source: 'skin',
    });
  });

  it('prefers a normal file of the selected skin over an @2x file of the default skin', () => {
    const low = createSkinResolver(manifest('low', ['hit300.png']), DEFAULT_SKIN);
    expect(low.image('hit300')).toEqual({
      url: 'ord://imported/skins/low/hit300.png',
      scale: 1,
      source: 'skin',
    });
  });

  it('falls back to the default skin per element', () => {
    expect(skin.image('approachcircle')?.url).toBe(`${DEFAULT_URL}/approachcircle.png`);
    expect(skin.image('hit300')).toEqual({
      url: `${DEFAULT_URL}/hit300%402x.png`,
      scale: 2,
      source: 'fallback',
    });
    expect(skin.sample('spinnerbonus')).toBe(`${DEFAULT_URL}/spinnerbonus.wav`);
    expect(skin.sample('combobreak')).toBe(`${selectedUrl}/combobreak.ogg`);
    // The font prefix of the selected skin has no glyphs anywhere.
    expect(skin.image('fonts/big-0')).toBeNull();
  });

  it('keeps a static element of the selected skin over an animation of the default skin', () => {
    expect(skin.animation('followpoint')).toEqual([
      { url: `${selectedUrl}/followpoint.png`, scale: 1, source: 'skin' },
    ]);
  });

  it('takes a whole animation from one skin', () => {
    expect(skin.animation('hit300').map((frame) => frame.url)).toEqual([
      `${DEFAULT_URL}/hit300-0.png`,
      `${DEFAULT_URL}/hit300-1.png`,
    ]);
    expect(skin.animation('sliderb', '').map((frame) => frame.url)).toEqual([
      `${selectedUrl}/sliderb0.png`,
      `${selectedUrl}/sliderb1.png`,
      `${selectedUrl}/sliderb2.png`,
    ]);
  });

  it('resolves each frame on its own when @2x and normal frames are mixed', () => {
    // The default skin's static hit100 is not used to fill the gap at frame 3.
    expect(skin.animation('hit100')).toEqual([
      { url: `${selectedUrl}/hit100-0%402x.png`, scale: 2, source: 'skin' },
      { url: `${selectedUrl}/hit100-1.png`, scale: 1, source: 'skin' },
      { url: `${selectedUrl}/hit100-2%402x.png`, scale: 2, source: 'skin' },
    ]);
  });

  it('names the skin each element comes from', () => {
    expect(skin.image('spinner-circle')?.source).toBe('skin');
    expect(skin.image('spinner-background')?.source).toBe('fallback');
    expect(skin.image('HITCIRCLE')?.source).toBe('skin');
    expect(skin.animation('hit300')[0]?.source).toBe('fallback');
  });

  it('treats the same manifest passed twice as a single skin', () => {
    const same = createSkinResolver(DEFAULT_SKIN, { ...DEFAULT_SKIN });
    expect(same.image('hitcircle')?.url).toBe(`${DEFAULT_URL}/hitcircle.png`);
    expect(same.image('hitcircle')?.source).toBe('skin');
    expect(same.image('nothing')).toBeNull();
  });
});

describe('createSkinResolver with the skin elements of a beatmap', () => {
  const selected = manifest('mine', [
    'hitcircle@2x.png',
    'cursor.png',
    'sliderstartcircle.png',
    'combobreak.wav',
    ...range(3).map((i) => `hit300-${i}.png`),
  ]);
  /** A beatmap set's folder, as the server indexes it. */
  const beatmap: BeatmapSetManifest = {
    id: 'stable:123 Artist - Title',
    files: Object.fromEntries(
      [
        'Artist - Title (Mapper) [Hard].osu',
        'audio.mp3',
        'bg.jpg',
        'HitCircle.png',
        'hitcircle@2x.png',
        'ApproachCircle@2x.png',
        'hit300.png',
        'sliderb0.png',
        'sliderb1.png',
        'default-1.png',
        'skin.ini',
        'combobreak.wav',
        'SB/cursor.png',
      ].map((name) => [fileIndexKey(name), name]),
    ),
  };
  const beatmapUrl = 'ord://stable/songs/123%20Artist%20-%20Title';
  const skin = createSkinResolver(selected, DEFAULT_SKIN, beatmap);

  it("takes the beatmap's image before the selected skin's and the fallback's", () => {
    expect(skin.image('hitcircle')).toEqual({
      url: `${beatmapUrl}/HitCircle.png`,
      scale: 1,
      source: 'beatmap',
    });
    expect(skin.image('default-1')?.source).toBe('beatmap');
    // What the beatmap lacks comes from the skins, element by element; files in its
    // sub-folders (a storyboard's) are not skin elements.
    expect(skin.image('cursor')?.url).toBe('ord://imported/skins/mine/cursor.png');
    expect(skin.image('hitcircleoverlay')?.source).toBe('fallback');
  });

  it("never takes an @2x file from the beatmap's folder", () => {
    // The beatmap's own hitcircle.png, at its size, though it also has hitcircle@2x.png.
    expect(skin.image('hitcircle')?.scale).toBe(1);
    // An element the beatmap has only as @2x is the skin's.
    expect(skin.image('approachcircle')).toEqual({
      url: `${DEFAULT_URL}/approachcircle.png`,
      scale: 1,
      source: 'fallback',
    });
  });

  it("takes a whole animation from the beatmap's folder when it has any form of it", () => {
    // The beatmap's still hit300 beats the selected skin's three frames.
    expect(skin.animation('hit300')).toEqual([
      { url: `${beatmapUrl}/hit300.png`, scale: 1, source: 'beatmap' },
    ]);
    expect(skin.animation('sliderb', '').map((frame) => frame.url)).toEqual([
      `${beatmapUrl}/sliderb0.png`,
      `${beatmapUrl}/sliderb1.png`,
    ]);
    expect(skin.animation('followpoint')[0]?.source).toBe('fallback');
  });

  it("keeps the selected skin's ini and samples", () => {
    // The beatmap's skin.ini is not read; its sounds are the hit sound module's.
    expect(skin.ini).toBe(selected.ini);
    expect(skin.sample('combobreak')).toBe('ord://imported/skins/mine/combobreak.wav');
  });

  it('passes over the selected skin to the beatmap, then the fallback skin', () => {
    expect(skin.fallbackImage('default-1')?.source).toBe('beatmap');
    expect(skin.fallbackImage('default-2')?.source).toBe('fallback');
    expect(skin.fallbackImage('cursor')?.source).toBe('fallback');
  });

  it('is the skins alone without the beatmap', () => {
    const plain = createSkinResolver(selected, DEFAULT_SKIN, null);
    expect(plain.image('hitcircle')?.url).toBe('ord://imported/skins/mine/hitcircle%402x.png');
    expect(plain.animation('hit300')).toHaveLength(3);
    expect(plain.fallbackImage('default-1')?.source).toBe('fallback');
  });
});

/** The resolver over the manifests `loadSkinManifests` fetches. */
async function loadSkin(skinId: string, fallbackSkinId: string | null) {
  const [selected, fallback] = await loadSkinManifests(skinId, fallbackSkinId);
  return createSkinResolver(selected, fallback);
}

describe('loadSkinManifests', () => {
  const manifests: Record<string, SkinManifest> = {
    [DEFAULT_ID]: DEFAULT_SKIN,
    'imported:other': manifest('other', ['hitcircle@2x.png']),
  };
  let requested: string[];

  /** Answers `library.skinManifest` the way the main process does. */
  function stubBridge(): void {
    requested = [];
    vi.stubGlobal('window', {
      ord: {
        invoke(channel: string, request: { id: string }) {
          requested.push(`${channel} ${request.id}`);
          const found = manifests[request.id];
          return Promise.resolve(
            found
              ? { ok: true, value: found }
              : { ok: false, error: { code: 'NOT_FOUND', message: 'Skin not found.' } },
          );
        },
      },
    });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks for the selected and the fallback manifest', async () => {
    stubBridge();
    const skin = await loadSkin('imported:other', DEFAULT_ID);
    expect([...requested].sort()).toEqual([
      'library.skinManifest builtin:clean',
      'library.skinManifest imported:other',
    ]);
    expect(skin.image('hitcircle')).toEqual({
      url: 'ord://imported/skins/other/hitcircle%402x.png',
      scale: 2,
      source: 'skin',
    });
    expect(skin.image('hitcircleoverlay')?.url).toBe(`${DEFAULT_URL}/hitcircleoverlay.png`);
  });

  it('asks once when the selected skin is the fallback skin', async () => {
    stubBridge();
    const skin = await loadSkin(DEFAULT_ID, DEFAULT_ID);
    expect(requested).toHaveLength(1);
    expect(skin.ini.general.name).toBe('Test Skin');
  });

  it('asks once when there is no fallback skin', async () => {
    stubBridge();
    const skin = await loadSkin('imported:other', null);
    expect(requested).toEqual(['library.skinManifest imported:other']);
    expect(skin.image('approachcircle')).toBeNull();
  });

  it('rejects with the error code when a skin does not exist', async () => {
    stubBridge();
    await expect(loadSkin('imported:gone', DEFAULT_ID)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('skin fonts', () => {
  const builtin = manifest(DEFAULT_ID, [
    ...range(10).map((i) => `default-${i}.png`),
    ...range(10).map((i) => `score-${i}.png`),
    'score-x.png',
    'score-comma.png',
  ]);
  const fontsIni = (prefixes: string) => `[Fonts]\n${prefixes}`;

  it('takes the glyphs under the prefix the skin sets', () => {
    const selected = manifest(
      'mine',
      [...range(10).map((i) => `Fonts/Combo-${i}.png`), 'fonts/combo-x.png', 'score-x.png'],
      fontsIni('ComboPrefix: fonts\\combo'),
    );
    const glyphs = fontGlyphImages(createSkinResolver(selected, builtin), 'combo');
    expect(glyphs.get('7')?.url).toBe('ord://imported/skins/mine/Fonts/Combo-7.png');
    expect(glyphs.get('x')?.url).toBe('ord://imported/skins/mine/fonts/combo-x.png');
  });

  it("falls back to the built-in skin's default glyphs when the prefix finds no 0", () => {
    const selected = manifest(
      'mine',
      // Its own score- glyphs are not used: the whole font comes from the fallback.
      ['nums/c-1.png', 'score-1.png', 'default-1.png'],
      fontsIni('ComboPrefix: nums/c\nScorePrefix: nums/c\nHitCirclePrefix: nums/c'),
    );
    const resolver = createSkinResolver(selected, builtin);
    const combo = fontGlyphImages(resolver, 'combo');
    expect(combo.get('1')?.url).toBe(`${DEFAULT_URL}/score-1.png`);
    expect(combo.get('x')?.url).toBe(`${DEFAULT_URL}/score-x.png`);
    expect(fontGlyphImages(resolver, 'score').get(',')?.url).toBe(`${DEFAULT_URL}/score-comma.png`);
    expect(fontGlyphImages(resolver, 'hitCircle').get('1')?.url).toBe(
      `${DEFAULT_URL}/default-1.png`,
    );
  });

  /** A beatmap set's folder holding some glyphs, as the server indexes it. */
  const beatmapFolder = (names: string[]): BeatmapSetManifest => ({
    id: 'stable:set',
    files: Object.fromEntries(names.map((name) => [fileIndexKey(name), name])),
  });
  const fromBeatmap = (name: string): string => `ord://stable/songs/set/${name}`;

  it("takes a beatmap's glyphs under the user skin's prefix before the skin's own", () => {
    const selected = manifest(
      'mine',
      [...range(10).map((i) => `nums/c-${i}.png`), ...range(10).map((i) => `default-${i}.png`)],
      fontsIni('ComboPrefix: nums/c'),
    );
    const beatmap = beatmapFolder(['nums/c-3.png', 'score-5.png', 'default-1.png']);
    const resolver = createSkinResolver(selected, builtin, beatmap);
    const combo = fontGlyphImages(resolver, 'combo');
    expect(combo.get('3')?.url).toBe(fromBeatmap('nums/c-3.png'));
    expect(combo.get('4')?.url).toBe('ord://imported/skins/mine/nums/c-4.png');
    // Under another prefix the beatmap's glyphs are not the font's.
    expect(combo.get('5')?.url).toBe('ord://imported/skins/mine/nums/c-5.png');
    const hitCircle = fontGlyphImages(resolver, 'hitCircle');
    expect(hitCircle.get('1')?.url).toBe(fromBeatmap('default-1.png'));
    expect(hitCircle.get('2')?.url).toBe('ord://imported/skins/mine/default-2.png');
  });

  it("falls back to the beatmap's default glyphs, then the built-in ones, without the skin's font", () => {
    const selected = manifest(
      'mine',
      // No glyph 0 under its prefix: the skin has no such font, and its default glyphs are
      // passed over with it.
      ['nums/c-1.png', 'default-1.png', 'default-2.png'],
      fontsIni('HitCirclePrefix: nums/c'),
    );
    const beatmap = beatmapFolder(['default-1.png', 'default-7.png']);
    const glyphs = fontGlyphImages(createSkinResolver(selected, builtin, beatmap), 'hitCircle');
    expect(glyphs.get('1')?.url).toBe(fromBeatmap('default-1.png'));
    expect(glyphs.get('7')?.url).toBe(fromBeatmap('default-7.png'));
    expect(glyphs.get('2')?.url).toBe(`${DEFAULT_URL}/default-2.png`);
    expect(glyphs.get('0')?.url).toBe(`${DEFAULT_URL}/default-0.png`);
  });

  it('leaves out single glyphs a skin lacks when it has the font', () => {
    const selected = manifest(
      'mine',
      ['nums/c-0.png', 'nums/c-1.png'],
      fontsIni('ComboPrefix: nums/c'),
    );
    const combo = fontGlyphImages(createSkinResolver(selected, builtin), 'combo');
    expect([...combo.keys()]).toEqual(['0', '1']);
  });
});
