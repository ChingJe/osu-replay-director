import { describe, expect, it } from 'vitest';
import { HitSoundFlags, SampleSet, defaultSkinIni, gainAt } from '@ord/core';
import type {
  BeatmapSetManifest,
  FileIndex,
  HitObject,
  HitSoundInfo,
  ProcessedBeatmap,
  SkinManifest,
} from '@ord/core';
import { HitSoundPlayer } from '../src/audio/hitsound-player.ts';
import {
  beatmapSampleUrls,
  createSampleSources,
  customSampleUrl,
  hitSoundUrls,
  playsNormal,
  sampleUrl,
  skinSoundUrl,
  sliderSlideUrls,
  sliderTickUrl,
} from '../src/audio/hitsounds.ts';
import type { SampleSources } from '../src/audio/hitsounds.ts';
import { SampleBank } from '../src/audio/sample-bank.ts';
import { createSkinResolver } from '../src/skin/index.ts';
import { FakeContext } from './fake-audio.ts';
import type { FakeGain } from './fake-audio.ts';

const { Normal, Whistle, Finish, Clap } = HitSoundFlags;

function index(paths: string[]): FileIndex {
  const files: FileIndex = {};
  for (const path of paths) files[path.toLowerCase()] = path;
  return files;
}

const SETS = ['normal', 'soft', 'drum'];
const SKIN_SAMPLES = [
  ...SETS.flatMap((set) =>
    ['hitnormal', 'hitwhistle', 'hitfinish', 'hitclap', 'sliderslide', 'sliderwhistle'].map(
      (name) => `${set}-${name}.wav`,
    ),
  ),
  'normal-slidertick.wav',
  'drum-slidertick.wav',
  'combobreak.wav',
  'spinnerbonus.wav',
  'FailSound.wav',
  'sectionpass.mp3',
  // A numbered file in a skin is never used.
  'soft-hitnormal2.wav',
];

function skinManifest(layered: boolean, paths = SKIN_SAMPLES): SkinManifest {
  const ini = defaultSkinIni();
  ini.general.layeredHitSounds = layered;
  return { id: 'imported:skin', files: index(paths), ini };
}

/** The sample files of a beatmap set, plus numbered and odd ones for the other rules. */
const BEATMAP: BeatmapSetManifest = {
  id: 'imported:1234567 Some Artist - Some Title',
  files: index([
    'audio.mp3',
    'soft-hitclap.wav',
    'normal-hitnormal.wav',
    'normal-hitclap.wav',
    'drum-hitnormal.wav',
    'drum-hitwhistle.wav',
    'soft-hitnormal2.wav',
    'Soft-HitFinish3.OGG',
    'soft-hitwhistle7.mp3',
    'soft-sliderslide2.wav',
    'normal-sliderwhistle.wav',
    'drum-slidertick.wav',
    'soft-slidertick5.wav',
    'Custom Hit.wav',
    'sfx/boom.ogg',
    // The beatmap's own combo break and fail sounds replace the skin's (any case).
    'ComboBreak.ogg',
    'failsound.mp3',
    // Other skin sounds placed in a beatmap folder are ignored.
    'spinnerbonus.wav',
  ]),
};

const S = 'ord://imported/skins/skin';
const B = 'ord://imported/songs/1234567%20Some%20Artist%20-%20Some%20Title';

function sources(layered = true, beatmap: BeatmapSetManifest | null = BEATMAP): SampleSources {
  return createSampleSources(beatmap, createSkinResolver(skinManifest(layered), null));
}

function info(overrides: Partial<HitSoundInfo> = {}): HitSoundInfo {
  return {
    hitSound: 0,
    normalSet: SampleSet.Soft,
    additionSet: SampleSet.Soft,
    index: 0,
    volume: 80,
    filename: '',
    ...overrides,
  };
}

describe('createSampleSources', () => {
  it('takes LayeredHitSounds from the selected skin', () => {
    expect(sources(true).layeredHitSounds).toBe(true);
    expect(sources(false).layeredHitSounds).toBe(false);
  });
});

describe('sampleUrl', () => {
  it('index 0 uses the skin only', () => {
    expect(sampleUrl('soft-hitclap', 0, sources())).toBe(`${S}/soft-hitclap.wav`);
    expect(sampleUrl('normal-hitnormal', 0, sources())).toBe(`${S}/normal-hitnormal.wav`);
  });

  it('index 1 uses the beatmap file without a number, else the skin', () => {
    expect(sampleUrl('soft-hitclap', 1, sources())).toBe(`${B}/soft-hitclap.wav`);
    expect(sampleUrl('normal-hitnormal', 1, sources())).toBe(`${B}/normal-hitnormal.wav`);
    expect(sampleUrl('normal-hitclap', 1, sources())).toBe(`${B}/normal-hitclap.wav`);
    expect(sampleUrl('drum-hitnormal', 1, sources())).toBe(`${B}/drum-hitnormal.wav`);
    expect(sampleUrl('drum-hitwhistle', 1, sources())).toBe(`${B}/drum-hitwhistle.wav`);
    // Not in the beatmap folder.
    expect(sampleUrl('soft-hitnormal', 1, sources())).toBe(`${S}/soft-hitnormal.wav`);
    expect(sampleUrl('soft-hitwhistle', 1, sources())).toBe(`${S}/soft-hitwhistle.wav`);
    expect(sampleUrl('drum-hitclap', 1, sources())).toBe(`${S}/drum-hitclap.wav`);
  });

  it('index 2 and above uses the beatmap file with that number, else the skin', () => {
    expect(sampleUrl('soft-hitnormal', 2, sources())).toBe(`${B}/soft-hitnormal2.wav`);
    expect(sampleUrl('soft-hitfinish', 3, sources())).toBe(`${B}/Soft-HitFinish3.OGG`);
    expect(sampleUrl('soft-hitwhistle', 7, sources())).toBe(`${B}/soft-hitwhistle7.mp3`);
    // The un-numbered beatmap file is not used for index >= 2: the skin's is.
    expect(sampleUrl('soft-hitclap', 2, sources())).toBe(`${S}/soft-hitclap.wav`);
    expect(sampleUrl('normal-hitnormal', 100, sources())).toBe(`${S}/normal-hitnormal.wav`);
    // A numbered file is not used for another number, and never from the skin.
    expect(sampleUrl('soft-hitnormal', 3, sources())).toBe(`${S}/soft-hitnormal.wav`);
  });

  it('takes the beatmap file in the order wav, mp3, ogg', () => {
    const set: BeatmapSetManifest = {
      id: BEATMAP.id,
      files: index([
        'soft-hitclap4.ogg',
        'soft-hitclap4.mp3',
        'soft-hitclap5.ogg',
        'soft-hitclap5.wav',
      ]),
    };
    expect(sampleUrl('soft-hitclap', 4, sources(true, set))).toBe(`${B}/soft-hitclap4.mp3`);
    expect(sampleUrl('soft-hitclap', 5, sources(true, set))).toBe(`${B}/soft-hitclap5.wav`);
  });

  it('is null when no source has the sample', () => {
    expect(sampleUrl('soft-slidertick', 0, sources())).toBeNull();
    expect(sampleUrl('soft-slidertick', 1, sources())).toBeNull();
  });

  it('uses the skin when there is no beatmap set', () => {
    expect(sampleUrl('soft-hitclap', 1, sources(true, null))).toBe(`${S}/soft-hitclap.wav`);
  });

  it('falls back from the selected skin to the built-in skin', () => {
    const selected: SkinManifest = {
      ...skinManifest(true, ['soft-hitclap.ogg']),
      id: 'imported:mine',
    };
    const builtin: SkinManifest = { ...skinManifest(true), id: 'builtin:clean' };
    const both = createSampleSources(BEATMAP, createSkinResolver(selected, builtin));
    expect(sampleUrl('soft-hitclap', 0, both)).toBe('ord://imported/skins/mine/soft-hitclap.ogg');
    expect(sampleUrl('soft-hitfinish', 0, both)).toBe(
      'ord://builtin/skins/clean/soft-hitfinish.wav',
    );
    // The beatmap folder still comes first.
    expect(sampleUrl('soft-hitclap', 1, both)).toBe(`${B}/soft-hitclap.wav`);
  });
});

describe('playsNormal', () => {
  it('always plays without additions or with the Normal bit', () => {
    expect(playsNormal(0, false)).toBe(true);
    expect(playsNormal(Normal, false)).toBe(true);
    expect(playsNormal(Normal | Clap, false)).toBe(true);
  });

  it('plays with additions only when layered', () => {
    for (const addition of [Whistle, Finish, Clap, Whistle | Finish | Clap]) {
      expect(playsNormal(addition, true)).toBe(true);
      expect(playsNormal(addition, false)).toBe(false);
    }
  });
});

describe('hitSoundUrls', () => {
  it('plays hitnormal alone when no flag is set', () => {
    expect(hitSoundUrls(info(), sources())).toEqual([`${S}/soft-hitnormal.wav`]);
    expect(hitSoundUrls(info({ hitSound: Normal }), sources(false))).toEqual([
      `${S}/soft-hitnormal.wav`,
    ]);
  });

  it('layers hitnormal under the additions when LayeredHitSounds is on', () => {
    expect(hitSoundUrls(info({ hitSound: Whistle | Finish | Clap }), sources(true))).toEqual([
      `${S}/soft-hitnormal.wav`,
      `${S}/soft-hitwhistle.wav`,
      `${S}/soft-hitfinish.wav`,
      `${S}/soft-hitclap.wav`,
    ]);
  });

  it('drops hitnormal for objects with additions when LayeredHitSounds is off', () => {
    expect(hitSoundUrls(info({ hitSound: Clap }), sources(false))).toEqual([
      `${S}/soft-hitclap.wav`,
    ]);
    expect(hitSoundUrls(info({ hitSound: Whistle | Finish }), sources(false))).toEqual([
      `${S}/soft-hitwhistle.wav`,
      `${S}/soft-hitfinish.wav`,
    ]);
    // An explicit Normal bit keeps it.
    expect(hitSoundUrls(info({ hitSound: Normal | Clap }), sources(false))).toEqual([
      `${S}/soft-hitnormal.wav`,
      `${S}/soft-hitclap.wav`,
    ]);
  });

  it('uses the normal set for hitnormal and the addition set for the rest', () => {
    const sound = info({
      hitSound: Whistle | Clap,
      normalSet: SampleSet.Drum,
      additionSet: SampleSet.Normal,
    });
    expect(hitSoundUrls(sound, sources())).toEqual([
      `${S}/drum-hitnormal.wav`,
      `${S}/normal-hitwhistle.wav`,
      `${S}/normal-hitclap.wav`,
    ]);
  });

  it('applies the index rules to every part separately', () => {
    // Index 1 on the real set: soft-hitclap comes from the beatmap, soft-hitnormal from the skin.
    expect(hitSoundUrls(info({ hitSound: Clap, index: 1 }), sources())).toEqual([
      `${S}/soft-hitnormal.wav`,
      `${B}/soft-hitclap.wav`,
    ]);
    expect(
      hitSoundUrls(
        info({
          hitSound: Whistle,
          index: 1,
          normalSet: SampleSet.Drum,
          additionSet: SampleSet.Drum,
        }),
        sources(),
      ),
    ).toEqual([`${B}/drum-hitnormal.wav`, `${B}/drum-hitwhistle.wav`]);
    expect(hitSoundUrls(info({ hitSound: Finish | Clap, index: 2 }), sources())).toEqual([
      `${B}/soft-hitnormal2.wav`,
      `${S}/soft-hitfinish.wav`,
      `${S}/soft-hitclap.wav`,
    ]);
    expect(hitSoundUrls(info({ hitSound: Finish, index: 3 }), sources(false))).toEqual([
      `${B}/Soft-HitFinish3.OGG`,
    ]);
  });

  it('leaves out samples that exist nowhere', () => {
    const bare = createSampleSources(
      null,
      createSkinResolver(skinManifest(true, ['soft-hitclap.wav']), null),
    );
    expect(hitSoundUrls(info({ hitSound: Whistle | Clap }), bare)).toEqual([
      `${S}/soft-hitclap.wav`,
    ]);
    expect(hitSoundUrls(info(), bare)).toEqual([]);
  });

  it('plays a custom file in place of hitnormal, additions still play', () => {
    expect(hitSoundUrls(info({ filename: 'custom hit.WAV' }), sources())).toEqual([
      `${B}/Custom%20Hit.wav`,
    ]);
    expect(
      hitSoundUrls(info({ filename: 'sfx\\boom.ogg', hitSound: Clap }), sources(false)),
    ).toEqual([`${B}/sfx/boom.ogg`, `${S}/soft-hitclap.wav`]);
  });

  it('finds a custom file by another supported extension', () => {
    expect(customSampleUrl('sfx/boom.wav', sources())).toBe(`${B}/sfx/boom.ogg`);
    expect(customSampleUrl('custom hit', sources())).toBe(`${B}/Custom%20Hit.wav`);
  });

  it('falls back to the regular hitnormal when the custom file is missing', () => {
    expect(hitSoundUrls(info({ filename: 'gone.wav' }), sources())).toEqual([
      `${S}/soft-hitnormal.wav`,
    ]);
    expect(hitSoundUrls(info({ filename: 'gone.wav', index: 2 }), sources())).toEqual([
      `${B}/soft-hitnormal2.wav`,
    ]);
    expect(hitSoundUrls(info({ filename: 'gone.wav', hitSound: Clap }), sources(true))).toEqual([
      `${S}/soft-hitnormal.wav`,
      `${S}/soft-hitclap.wav`,
    ]);
    // The regular rules apply in full, including LayeredHitSounds off.
    expect(hitSoundUrls(info({ filename: 'gone.wav', hitSound: Clap }), sources(false))).toEqual([
      `${S}/soft-hitclap.wav`,
    ]);
    // Custom files are never taken from the skin.
    expect(customSampleUrl('combobreak.wav', sources(true, null))).toBeNull();
  });
});

describe('slider and skin sounds', () => {
  it('loops sliderslide of the normal set', () => {
    expect(sliderSlideUrls(info(), sources())).toEqual([`${S}/soft-sliderslide.wav`]);
    expect(sliderSlideUrls(info({ normalSet: SampleSet.Drum, hitSound: Clap }), sources())).toEqual(
      [`${S}/drum-sliderslide.wav`],
    );
  });

  it('adds sliderwhistle of the addition set for whistle sliders', () => {
    const whistle = info({ hitSound: Whistle, additionSet: SampleSet.Normal });
    expect(sliderSlideUrls(whistle, sources(true))).toEqual([
      `${S}/soft-sliderslide.wav`,
      `${S}/normal-sliderwhistle.wav`,
    ]);
    // Not layered: the whistle replaces the slide sound.
    expect(sliderSlideUrls(whistle, sources(false))).toEqual([`${S}/normal-sliderwhistle.wav`]);
    expect(sliderSlideUrls(info({ hitSound: Finish }), sources(false))).toEqual([]);
  });

  it('applies the index rules to slide sounds', () => {
    expect(sliderSlideUrls(info({ index: 2 }), sources())).toEqual([`${B}/soft-sliderslide2.wav`]);
    expect(sliderSlideUrls(info({ index: 1 }), sources())).toEqual([`${S}/soft-sliderslide.wav`]);
    expect(
      sliderSlideUrls(
        info({ index: 1, hitSound: Whistle, additionSet: SampleSet.Normal }),
        sources(),
      ),
    ).toEqual([`${S}/soft-sliderslide.wav`, `${B}/normal-sliderwhistle.wav`]);
  });

  it('resolves slidertick by normal set and index', () => {
    expect(sliderTickUrl(info({ normalSet: SampleSet.Normal }), sources())).toBe(
      `${S}/normal-slidertick.wav`,
    );
    expect(sliderTickUrl(info({ normalSet: SampleSet.Drum, index: 1 }), sources())).toBe(
      `${B}/drum-slidertick.wav`,
    );
    expect(sliderTickUrl(info({ index: 5 }), sources())).toBe(`${B}/soft-slidertick5.wav`);
    // The skin has no soft-slidertick.
    expect(sliderTickUrl(info(), sources())).toBeNull();
  });

  it('takes combobreak and failsound from the beatmap folder first', () => {
    expect(skinSoundUrl('combobreak', sources())).toBe(`${B}/ComboBreak.ogg`);
    expect(skinSoundUrl('failsound', sources())).toBe(`${B}/failsound.mp3`);
    // The other skin sounds are the skin's, even when the beatmap folder has them.
    expect(skinSoundUrl('spinnerbonus', sources())).toBe(`${S}/spinnerbonus.wav`);
    expect(skinSoundUrl('spinnerspin', sources())).toBeNull();
  });

  it('takes skin sounds from the skin when the beatmap folder lacks them or is ignored', () => {
    expect(skinSoundUrl('combobreak', sources(true, null))).toBe(`${S}/combobreak.wav`);
    expect(skinSoundUrl('failsound', sources(true, null))).toBe(`${S}/FailSound.wav`);
    const plain: BeatmapSetManifest = { id: BEATMAP.id, files: index(['audio.mp3']) };
    expect(skinSoundUrl('combobreak', sources(true, plain))).toBe(`${S}/combobreak.wav`);
    expect(skinSoundUrl('failsound', sources(true, plain))).toBe(`${S}/FailSound.wav`);
  });
});

/** Only the fields the audio code reads. */
function beatmapOf(objects: Partial<HitObject>[]): ProcessedBeatmap {
  return { hitObjects: objects } as unknown as ProcessedBeatmap;
}

const TEST_BEATMAP = beatmapOf([
  { kind: 'circle', hitSound: info({ hitSound: Clap, index: 1 }) },
  { kind: 'circle', hitSound: info({ hitSound: Clap, index: 1 }) },
  {
    kind: 'slider',
    hitSound: info({ hitSound: Whistle, normalSet: SampleSet.Normal }),
    edgeSounds: [
      info({ hitSound: Finish }),
      info({ index: 2 }),
      info({ filename: 'Custom Hit.wav' }),
    ],
  },
  { kind: 'spinner', hitSound: info({ normalSet: SampleSet.Drum }) },
]);

describe('sources without a beatmap set', () => {
  const on = sources();
  const off = createSampleSources(null, createSkinResolver(skinManifest(true), null));

  it('treats every sample index as 0: the skin file, where on gives the beatmap file', () => {
    const cases: [name: string, index: number, beatmapFile: string][] = [
      ['soft-hitclap', 1, 'soft-hitclap.wav'],
      ['normal-hitnormal', 1, 'normal-hitnormal.wav'],
      ['drum-hitwhistle', 1, 'drum-hitwhistle.wav'],
      ['soft-hitfinish', 3, 'Soft-HitFinish3.OGG'],
      ['soft-sliderslide', 2, 'soft-sliderslide2.wav'],
      ['normal-sliderwhistle', 1, 'normal-sliderwhistle.wav'],
      ['drum-slidertick', 1, 'drum-slidertick.wav'],
    ];
    for (const [name, sampleIndex, beatmapFile] of cases) {
      expect(sampleUrl(name, sampleIndex, on), name).toBe(`${B}/${beatmapFile}`);
      expect(sampleUrl(name, sampleIndex, off), name).toBe(`${S}/${name}.wav`);
    }
    // A numbered sample the skin has no plain version of plays nothing.
    expect(sampleUrl('soft-slidertick', 5, on)).toBe(`${B}/soft-slidertick5.wav`);
    expect(sampleUrl('soft-slidertick', 5, off)).toBeNull();
  });

  it('keeps the sample sets and additions of the beatmap', () => {
    const hit = info({
      hitSound: Whistle | Clap,
      normalSet: SampleSet.Normal,
      additionSet: SampleSet.Drum,
      index: 1,
    });
    expect(hitSoundUrls(hit, on)).toEqual([
      `${B}/normal-hitnormal.wav`,
      `${B}/drum-hitwhistle.wav`,
      `${S}/drum-hitclap.wav`,
    ]);
    expect(hitSoundUrls(hit, off)).toEqual([
      `${S}/normal-hitnormal.wav`,
      `${S}/drum-hitwhistle.wav`,
      `${S}/drum-hitclap.wav`,
    ]);
  });

  it('ignores a custom file named by the object: the regular hitnormal plays', () => {
    const hit = info({ filename: 'Custom Hit.wav', hitSound: Finish });
    expect(customSampleUrl('Custom Hit.wav', on)).toBe(`${B}/Custom%20Hit.wav`);
    expect(customSampleUrl('Custom Hit.wav', off)).toBeNull();
    expect(hitSoundUrls(hit, on)).toEqual([`${B}/Custom%20Hit.wav`, `${S}/soft-hitfinish.wav`]);
    expect(hitSoundUrls(hit, off)).toEqual([`${S}/soft-hitnormal.wav`, `${S}/soft-hitfinish.wav`]);
  });

  it('uses the skin for slide and tick sounds', () => {
    const body = info({ hitSound: Whistle, normalSet: SampleSet.Drum, index: 1 });
    expect(sliderTickUrl(body, on)).toBe(`${B}/drum-slidertick.wav`);
    expect(sliderTickUrl(body, off)).toBe(`${S}/drum-slidertick.wav`);
    const slide = info({ hitSound: Whistle, additionSet: SampleSet.Normal, index: 1 });
    expect(sliderSlideUrls(slide, on)).toContain(`${B}/normal-sliderwhistle.wav`);
    expect(sliderSlideUrls(slide, off)).toEqual([
      `${S}/soft-sliderslide.wav`,
      `${S}/normal-sliderwhistle.wav`,
    ]);
  });

  it('plays at the volume of the beatmap either way', async () => {
    const context = new FakeContext();
    const bank = new SampleBank(context, { fetchData: () => Promise.resolve(new ArrayBuffer(8)) });
    const player = new HitSoundPlayer(bank, off);
    await bank.preload([`${S}/soft-hitnormal.wav`, `${S}/soft-hitclap.wav`]);
    player.playHitSound(info({ hitSound: Clap, index: 1, volume: 35 }));
    // The bank's own output gain comes first; each playing sample adds one.
    expect(context.gains.slice(1).map((gain) => gain.gain.value)).toEqual([0.35, 0.35]);
  });

  it('preloads nothing from the beatmap folder', () => {
    const urls = beatmapSampleUrls(TEST_BEATMAP, off);
    expect(beatmapSampleUrls(TEST_BEATMAP, on).some((url) => url.startsWith(B))).toBe(true);
    expect(urls.filter((url) => url.startsWith(B))).toEqual([]);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((url) => url.startsWith(S))).toBe(true);
  });
});

describe('beatmapSampleUrls', () => {
  it('collects every sample once', () => {
    const urls = beatmapSampleUrls(TEST_BEATMAP, sources());
    expect(new Set(urls).size).toBe(urls.length);
    expect([...urls].sort()).toEqual(
      [
        // Circles.
        `${S}/soft-hitnormal.wav`,
        `${B}/soft-hitclap.wav`,
        // Slider edges; the body's own hit sound is not a hit.
        `${S}/soft-hitfinish.wav`,
        `${B}/soft-hitnormal2.wav`,
        `${B}/Custom%20Hit.wav`,
        // Slider body.
        `${S}/normal-sliderslide.wav`,
        `${S}/soft-sliderwhistle.wav`,
        `${S}/normal-slidertick.wav`,
        // Spinner.
        `${S}/drum-hitnormal.wav`,
        // Skin sounds (the skin has no spinnerspin; the beatmap replaces two of them).
        `${B}/ComboBreak.ogg`,
        `${S}/spinnerbonus.wav`,
        `${B}/failsound.mp3`,
      ].sort(),
    );
  });
});

describe('SampleBank', () => {
  function setup() {
    const context = new FakeContext();
    const fetched: string[] = [];
    const failing = new Set<string>();
    const pending: (() => void)[] = [];
    let hold = false;
    const bank = new SampleBank(context, {
      fetchData: async (url) => {
        fetched.push(url);
        if (hold) await new Promise<void>((resolve) => pending.push(resolve));
        if (failing.has(url)) throw new Error('HTTP 404');
        if (url.includes('empty')) return new ArrayBuffer(0);
        if (url.includes('tiny')) return new ArrayBuffer(4);
        const bytes = new Uint8Array(8);
        if (url.includes('broken')) bytes[0] = 0xff;
        return bytes.buffer;
      },
    });
    return {
      context,
      bank,
      fetched,
      failing,
      holdFetches: () => {
        hold = true;
      },
      releaseFetches: () => {
        for (const resolve of pending.splice(0)) resolve();
      },
    };
  }

  it('fetches and decodes each URL once', async () => {
    const { context, bank, fetched } = setup();
    const first = bank.load('/a.wav');
    const second = bank.load('/a.wav');
    expect(await first).toBe(await second);
    expect(await first).not.toBeNull();
    await bank.load('/a.wav');
    await bank.preload(['/a.wav', '/b.wav', '/b.wav']);
    expect(fetched).toEqual(['/a.wav', '/b.wav']);
    expect(context.decodeCalls).toBe(2);
    expect(bank.isLoaded('/a.wav')).toBe(true);
    expect(bank.isLoaded('/c.wav')).toBe(false);
  });

  it('plays a loaded sample through its own gain and the bank gain', async () => {
    const { context, bank } = setup();
    await bank.preload(['/a.wav']);
    expect(bank.play('/a.wav', 0.8)).not.toBeNull();

    const [master, voice] = context.gains;
    expect(master!.gain.value).toBe(1);
    expect(master!.outputs).toEqual([context.destination]);
    expect(voice!.gain.value).toBe(0.8);
    expect(voice!.outputs).toEqual([master]);
    const source = context.sources[0]!;
    expect(source.outputs).toEqual([voice]);
    expect(source.started).toEqual({ when: 0, offset: 0 });
    expect(source.loop).toBe(false);
    expect(source.buffer).toBe(await bank.load('/a.wav'));

    // Nodes are released when the sound ends.
    source.finish();
    expect(source.outputs).toHaveLength(0);
    expect(voice!.outputs).toHaveLength(0);
  });

  it('can play the same sample several times at once', async () => {
    const { context, bank } = setup();
    await bank.preload(['/a.wav']);
    bank.play('/a.wav');
    bank.play('/a.wav', 0.3);
    expect(context.activeSources).toHaveLength(2);
    expect(context.gains[1]!.gain.value).toBe(1);
    expect(context.gains[2]!.gain.value).toBe(0.3);
  });

  it('skips a sample that is not loaded yet and starts loading it', async () => {
    const { context, bank, fetched } = setup();
    expect(bank.play('/late.wav')).toBeNull();
    expect(context.sources).toHaveLength(0);
    expect(fetched).toEqual(['/late.wav']);
    // Still loading: skipped again, not fetched again.
    expect(bank.play('/late.wav')).toBeNull();
    expect(fetched).toEqual(['/late.wav']);
    await bank.load('/late.wav');
    expect(bank.play('/late.wav')).not.toBeNull();
  });

  it('remembers undecodable and empty files as silent', async () => {
    const { context, bank, fetched } = setup();
    expect(await bank.preload(['/broken.wav', '/empty.wav'])).toEqual([]);
    expect(await bank.load('/broken.wav')).toBeNull();
    expect(bank.isLoaded('/broken.wav')).toBe(true);
    expect(bank.isLoaded('/empty.wav')).toBe(true);
    expect(bank.play('/broken.wav')).toBeNull();
    expect(bank.play('/empty.wav')).toBeNull();
    expect(fetched).toEqual(['/broken.wav', '/empty.wav']);
    // The empty file was never handed to the decoder.
    expect(context.decodeCalls).toBe(1);
    expect(context.sources).toHaveLength(0);
  });

  it('treats a decoded buffer of only a few frames as silent', async () => {
    const { context, bank } = setup();
    // A 48-byte .wav decodes to one frame.
    context.decodedDurationOf = (bytes) => (bytes === 4 ? 1 / 44100 : 1);
    await bank.preload(['/tiny.wav', '/a.wav']);
    expect(await bank.load('/tiny.wav')).toBeNull();
    expect(bank.isLoaded('/tiny.wav')).toBe(true);
    expect(bank.play('/tiny.wav')).toBeNull();
    bank.playLoop('/tiny.wav').stop();
    expect(context.sources).toHaveLength(0);
    expect(bank.play('/a.wav')).not.toBeNull();
  });

  it('reports failed fetches from preload and retries them later', async () => {
    const { bank, fetched, failing } = setup();
    failing.add('/gone.wav');
    expect(await bank.preload(['/a.wav', '/gone.wav'])).toEqual(['/gone.wav']);
    expect(bank.isLoaded('/gone.wav')).toBe(false);
    expect(bank.play('/a.wav')).not.toBeNull();

    // Playing does not request a failed URL again...
    expect(bank.play('/gone.wav')).toBeNull();
    bank.playLoop('/gone.wav').stop();
    bank.request('/gone.wav');
    await Promise.resolve();
    expect(fetched).toEqual(['/a.wav', '/gone.wav']);
    expect(await bank.preload(['/gone.wav'])).toEqual(['/gone.wav']);
    expect(fetched).toEqual(['/a.wav', '/gone.wav', '/gone.wav']);

    // ...an explicit load does.
    failing.clear();
    expect(await bank.load('/gone.wav')).not.toBeNull();
    expect(fetched).toEqual(['/a.wav', '/gone.wav', '/gone.wav', '/gone.wav']);
    expect(bank.play('/gone.wav')).not.toBeNull();
    expect(await bank.preload(['/gone.wav'])).toEqual([]);
  });

  it('loops until the handle is stopped', async () => {
    const { context, bank } = setup();
    await bank.preload(['/slide.wav']);
    const loop = bank.playLoop('/slide.wav', 0.6);
    const source = context.sources[0]!;
    const voice = context.gains[1]!;
    expect(source.loop).toBe(true);
    expect(voice.gain.value).toBe(0.6);

    loop.stop();
    expect(source.stopped).toBe(true);
    expect(source.outputs).toHaveLength(0);
    expect(voice.outputs).toHaveLength(0);
    // Idempotent.
    loop.stop();
    expect(source.outputs).toHaveLength(0);
  });

  it('schedules a sound at a context time and cancels it before it plays', async () => {
    const { context, bank } = setup();
    await bank.preload(['/a.wav']);
    const later = bank.play('/a.wav', 1, 12.5)!;
    bank.play('/a.wav', 1, -3);
    bank.play('/a.wav', 1, Number.NaN);
    expect(context.sources.map((source) => source.started?.when)).toEqual([12.5, 0, 0]);
    later.stop();
    expect(context.sources[0]!.stopped).toBe(true);
    expect(context.sources[0]!.outputs).toEqual([]);
    // A sound that has ended by itself is left alone.
    const ended = bank.play('/a.wav')!;
    context.sources[3]!.finish();
    ended.stop();
    expect(context.sources[3]!.stopped).toBe(false);
  });

  it('changes the rate of a sound through its handle', async () => {
    const { context, bank } = setup();
    await bank.preload(['/a.wav']);
    const loop = bank.playLoop('/a.wav');
    loop.setRate(1.5);
    loop.setRate(0);
    expect(context.sources[0]!.playbackRate.value).toBe(1.5);
    loop.stop();
    loop.setRate(2);
    expect(context.sources[0]!.playbackRate.value).toBe(1.5);
  });

  it('returns an inert loop handle for an unavailable sample', async () => {
    const { context, bank } = setup();
    const loop = bank.playLoop('/missing.wav');
    loop.setRate(0.5);
    loop.stop();
    await bank.load('/missing.wav');
    expect(context.sources).toHaveLength(0);
  });

  it('clamps volumes', async () => {
    const { context, bank } = setup();
    await bank.preload(['/a.wav']);
    bank.play('/a.wav', -2);
    bank.play('/a.wav', 1.2);
    expect(context.gains[1]!.gain.value).toBe(0);
    expect(context.gains[2]!.gain.value).toBe(1);
  });

  it('discards loads that finish after dispose()', async () => {
    const { context, bank, holdFetches, releaseFetches } = setup();
    holdFetches();
    const stale = bank.load('/a.wav');
    bank.dispose();
    releaseFetches();
    expect(await stale).not.toBeNull();
    // Nothing is kept of it: the bank does not hold on to decoded audio.
    expect(bank.isLoaded('/a.wav')).toBe(false);
    expect(context.gains[0]!.outputs).toEqual([]);
  });
});

describe('HitSoundPlayer', () => {
  async function setup(layered = true) {
    const context = new FakeContext();
    const fetched: string[] = [];
    const bank = new SampleBank(context, {
      fetchData: (url) => {
        fetched.push(url);
        return Promise.resolve(new ArrayBuffer(8));
      },
    });
    const player = new HitSoundPlayer(bank, sources(layered));
    const failed = await player.preload(TEST_BEATMAP);
    const urlOf = new Map<unknown, string>();
    for (const url of fetched) urlOf.set(await bank.load(url), url);
    /** URL and volume of every source started so far. */
    const played = () =>
      context.sources.map((source) => ({
        url: urlOf.get(source.buffer),
        volume: (source.outputs[0] as { gain?: { value: number } } | undefined)?.gain?.value,
        loop: source.loop,
        stopped: source.stopped,
      }));
    return { context, bank, player, fetched, failed, played };
  }

  it('preloads everything the beatmap needs', async () => {
    const { fetched, failed, bank } = await setup();
    expect(failed).toEqual([]);
    expect([...fetched].sort()).toEqual([...beatmapSampleUrls(TEST_BEATMAP, sources())].sort());
    expect(fetched.every((url) => bank.isLoaded(url))).toBe(true);
  });

  it('plays all parts of a hit sound at the volume of the hit sound', async () => {
    const { player, played } = await setup();
    player.playHitSound(info({ hitSound: Clap, index: 1, volume: 60 }));
    expect(played()).toEqual([
      { url: `${S}/soft-hitnormal.wav`, volume: 0.6, loop: false, stopped: false },
      { url: `${B}/soft-hitclap.wav`, volume: 0.6, loop: false, stopped: false },
    ]);
  });

  it('schedules every part of a hit sound at one time and cancels them together', async () => {
    const { context, player } = await setup();
    const handle = player.playHitSound(info({ hitSound: Clap, index: 1, volume: 60 }), 3.5);
    expect(context.sources.map((source) => source.started?.when)).toEqual([3.5, 3.5]);
    handle.stop();
    expect(context.activeSources).toEqual([]);
    expect(player.playSliderTick(info({ normalSet: SampleSet.Normal }), 4).stop).toBeTypeOf(
      'function',
    );
    expect(context.sources[2]!.started?.when).toBe(4);
  });

  it('respects LayeredHitSounds off', async () => {
    const { player, played } = await setup(false);
    player.playHitSound(info({ hitSound: Clap, index: 1, volume: 100 }));
    expect(played().map((sound) => sound.url)).toEqual([`${B}/soft-hitclap.wav`]);
  });

  it('plays slider ticks and skin sounds', async () => {
    const { player, played } = await setup();
    player.playSliderTick(info({ normalSet: SampleSet.Normal, volume: 50 }));
    // No soft-slidertick anywhere: silent.
    player.playSliderTick(info());
    player.playSkinSound('combobreak');
    player.playSkinSound('spinnerbonus', 7.25);
    player.playSkinSound('spinnerspin');
    expect(played().map(({ url, volume }) => ({ url, volume }))).toEqual([
      { url: `${S}/normal-slidertick.wav`, volume: 0.5 },
      // The beatmap folder's own combo break sound.
      { url: `${B}/ComboBreak.ogg`, volume: 1 },
      { url: `${S}/spinnerbonus.wav`, volume: 1 },
    ]);
  });

  it('loops the slide sound until stopped', async () => {
    const { player, played } = await setup();
    const body = info({ hitSound: Whistle, normalSet: SampleSet.Normal, volume: 70 });
    player.startSliderSlide(body);
    // Starting the same slide again does not restart it.
    player.startSliderSlide(body);
    expect(played()).toEqual([
      { url: `${S}/normal-sliderslide.wav`, volume: 0.7, loop: true, stopped: false },
      { url: `${S}/soft-sliderwhistle.wav`, volume: 0.7, loop: true, stopped: false },
    ]);

    player.stopSliderSlide();
    expect(played().every((sound) => sound.stopped)).toBe(true);
    player.stopSliderSlide();

    player.startSliderSlide(body);
    expect(played()).toHaveLength(4);
  });

  it('replaces the slide sound when another slider starts', async () => {
    const { context, player, played } = await setup();
    player.startSliderSlide(info({ normalSet: SampleSet.Normal }));
    player.startSliderSlide(info({ hitSound: Finish, normalSet: SampleSet.Normal, volume: 40 }));
    // (A stopped loop is disconnected, so its volume is no longer visible here.)
    expect(played()).toEqual([
      { url: `${S}/normal-sliderslide.wav`, volume: undefined, loop: true, stopped: true },
      { url: `${S}/normal-sliderslide.wav`, volume: 0.4, loop: true, stopped: false },
    ]);
    expect(context.activeSources).toHaveLength(1);
  });

  it('starts the slide sound on a later call when its samples were not loaded yet', async () => {
    const { context, bank, player, fetched, played } = await setup();
    // soft-sliderslide was not preloaded; soft-sliderwhistle was.
    const body = info({ hitSound: Whistle });
    const slideUrl = `${S}/soft-sliderslide.wav`;
    expect(bank.isLoaded(slideUrl)).toBe(false);

    const before = fetched.length;
    player.startSliderSlide(body);
    player.startSliderSlide(body);
    // Nothing started, not even the part that was loaded; the missing one is requested once.
    expect(context.sources).toHaveLength(0);
    expect(fetched.slice(before)).toEqual([slideUrl]);

    await bank.load(slideUrl);
    player.startSliderSlide(body);
    player.startSliderSlide(body);
    expect(played().map((sound) => sound.loop && !sound.stopped)).toEqual([true, true]);
    player.stopSliderSlide();
    expect(context.activeSources).toHaveLength(0);
  });

  it('counts permanently silent slide samples as started', async () => {
    const context = new FakeContext();
    const fetched: string[] = [];
    const bank = new SampleBank(context, {
      fetchData: (url) => {
        fetched.push(url);
        // Header-only files, like the default skin's slide sounds.
        return Promise.resolve(new ArrayBuffer(0));
      },
    });
    const player = new HitSoundPlayer(bank, sources());
    await bank.preload(sliderSlideUrls(info(), sources()));
    for (let i = 0; i < 5; i++) player.startSliderSlide(info());
    expect(fetched).toHaveLength(1);
    expect(context.sources).toHaveLength(0);
    player.stopSliderSlide();
  });

  it('multiplies the sample’s volume, the bank’s volume and the level of the video’s mix', async () => {
    const { player, bank, played } = await setup();
    bank.setVolume(0.5);
    player.playSkinSound('combobreak', undefined, 0.5);
    player.playHitSound(info(), undefined, 0.25);
    const [skin, hit] = played().slice(-2);
    // The skin sound has volume 1 of its own; the bank's volume sits on the bank's own node.
    expect(skin?.volume).toBeCloseTo(0.5, 9);
    expect(hit?.volume).toBeCloseTo((info().volume / 100) * 0.25, 9);
    // With no level the sample's own volume is unchanged.
    player.playSkinSound('combobreak');
    expect(played().at(-1)?.volume).toBe(1);
  });

  /** The gain a gain node has at context time `at`, read off its automation as a browser would. */
  function gainOnNode(node: FakeGain, at: number): number {
    let value = node.gain.value;
    let from = { value, time: -Infinity };
    for (const event of node.gain.events) {
      if (event.time > at) {
        if (event.kind === 'ramp') {
          const span = event.time - from.time;
          return from.value + ((event.value - from.value) * (at - from.time)) / span;
        }
        break;
      }
      value = event.value;
      from = { value, time: event.time };
    }
    return value;
  }

  // A fade like the mix's: 1 up to 1 s, straight down to 0.2 at 3 s (beatmap time), then held.
  const fade = [
    { at: 1000, gain: 1 },
    { at: 3000, gain: 0.2 },
  ];
  /**
   * Frame step of the playback screen (60 Hz). The measured gain trails the level because each
   * frame's 30 ms ramp is replaced by the next frame's before it ends: the error e obeys
   * e' = e * (1 - 16.7/30) + slope * 16.7 ms, which settles at slope * 30 ms = 0.4 per s * 0.03 s
   * = 0.012 (from below). A different frame rate or ramp length changes this limit.
   */
  const FRAME_MS = 1000 / 60;
  const FADE_TOLERANCE = 0.4 * 0.03 + 1e-6;

  /** Runs 4 s of frames; `ask` is called at every frame with the level of the fade. */
  function runFrames(
    context: FakeContext,
    ask: (level: number) => void,
    check: (ms: number, node: () => FakeGain) => void,
  ) {
    for (let ms = 0; ms <= 4000; ms += FRAME_MS) {
      context.perf = context.origin + ms;
      ask(gainAt(fade, ms));
      check(ms, () => context.gains.at(-1)!);
    }
  }

  it('lets a slide loop follow the mix’s level over the whole slide', async () => {
    const { context, player } = await setup();
    const body = info({ hitSound: Whistle, normalSet: SampleSet.Normal, volume: 100 });
    // The last two gains made are the slide's (the bank's output gain is the first one).
    let seen = 0;
    runFrames(
      context,
      (level) => player.startSliderSlide(body, level),
      (ms) => {
        if (ms < 100) return;
        // Both parts of the slide sound follow the level at every frame, within the ramp's lag.
        for (const node of context.gains.slice(-2)) {
          expect(Math.abs(gainOnNode(node, context.currentTime) - gainAt(fade, ms))).toBeLessThan(
            FADE_TOLERANCE,
          );
          seen++;
        }
      },
    );
    expect(seen).toBeGreaterThan(300);
    // One slide the whole time: nothing restarted.
    expect(context.sources).toHaveLength(2);
    expect(context.sources.every((source) => !source.stopped)).toBe(true);
    // The gain really fell (the check above would pass for a constant if the fade were flat).
    expect(gainOnNode(context.gains.at(-1)!, 3.9)).toBeCloseTo(0.2, 2);
  });

  it('lets a spin loop follow the mix’s level', async () => {
    const { context, player } = await setup();
    const spin = player.loopSkinSound('spinnerbonus', 1);
    const node = context.gains.at(-1)!;
    runFrames(
      context,
      (level) => spin.setVolume(level),
      (ms) => {
        expect(Math.abs(gainOnNode(node, context.currentTime) - gainAt(fade, ms))).toBeLessThan(
          FADE_TOLERANCE,
        );
      },
    );
    expect(gainOnNode(node, 3.9)).toBeCloseTo(0.2, 2);
  });

  it('adds no automation to a loop while the level is flat', async () => {
    const { context, player } = await setup();
    const body = info({ hitSound: Whistle, normalSet: SampleSet.Normal, volume: 70 });
    const spin = player.loopSkinSound('spinnerbonus', 0.5);
    for (let frame = 0; frame < 120; frame++) {
      context.advance(FRAME_MS);
      player.startSliderSlide(body, 0.5);
      spin.setVolume(0.5);
    }
    expect(context.gains.slice(1).flatMap((node) => node.gain.events)).toEqual([]);
    expect(context.gains.slice(1).flatMap((node) => node.gain.cancels)).toEqual([]);
  });

  it('does not touch a loop that was stopped', async () => {
    const { context, player } = await setup();
    const spin = player.loopSkinSound('spinnerbonus', 1);
    const node = context.gains.at(-1)!;
    spin.stop();
    spin.setVolume(0.3);
    expect(node.gain.events).toEqual([]);
  });

  it('loops skin sounds through a handle', async () => {
    const { context, player } = await setup();
    const bonus = player.loopSkinSound('spinnerbonus');
    expect(context.activeSources).toHaveLength(1);
    expect(context.activeSources[0]!.loop).toBe(true);
    bonus.stop();
    expect(context.activeSources).toHaveLength(0);
    // Missing in the skin: an inert handle and no request.
    const { fetched } = await setup();
    const before = fetched.length;
    player.loopSkinSound('spinnerspin').stop();
    expect(fetched).toHaveLength(before);
  });
});
