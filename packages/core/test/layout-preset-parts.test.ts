import {
  gameSoundClipsOf,
  playfieldClipsOf,
  withPlayfieldSeed,
} from '../src/edit/playfield-look.ts';
import { seedOfSkinPart } from '../src/layout-presets/skin-part.ts';
import { TRACKS_CONTEXT } from './tracks-context.ts';
import { describe, expect, it } from 'vitest';
import {
  sampleExportJob,
  sampleJobWithScenePack,
  withScenePack,
  sampleReplayJob,
} from '../../../test-support/export-job.ts';
import {
  SAMPLE_ACCENT,
  layoutPresetWithAsset,
  sampleLayoutPreset,
} from '../../../test-support/layout-presets.ts';
import { assetTypeOfBytes } from '../src/asset-magic.ts';
import { cardClipsOf } from '../src/edit/card-look.ts';
import { themedClipsOf } from '../src/edit/clip-theme.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import { checkExportJob } from '../src/export/validate.ts';
import { checkLayoutPreset } from '../src/layout-presets/check-layout-preset.ts';
import { layoutPresetChanges } from '../src/layout-presets/layout-preset-changes.ts';
import {
  applyLayoutPresetToJob,
  layoutPresetWithParts,
  skinByName,
} from '../src/layout-presets/layout-preset-parts.ts';
import { LAYOUT_PRESET_PARTS, layoutPresetOfShape } from '../src/layout-presets/layout-preset.ts';
import { CLASSIC_THEME, classicThemeWithAccent } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { applyStyle, newElement } from '../src/edit/thumbnail-edit.ts';
import { backgroundsOfCards } from '../src/edit/card-backgrounds.ts';
import { sceneStyleTiming } from '../src/style-packs/scene-style-timing.ts';

describe('the themes of a layout preset in a job', () => {
  const PINK = classicThemeWithAccent('#ff5fa2');

  it('leaves the accent of the job when the cards of the layout preset are classic', () => {
    const base = sampleExportJob();
    for (const clip of themedClipsOf(base.timeline)) clip.theme = PINK;
    const layoutPreset = sampleLayoutPreset();
    for (const kind of SCENE_KINDS) {
      layoutPreset.parts.scenes![kind] = layoutPreset.parts.scenes![kind].map((look) => ({
        ...look,
        theme: structuredClone(CLASSIC_THEME) as ComponentTheme,
      }));
    }
    const made = applyLayoutPresetToJob(base, layoutPresetWithParts(layoutPreset, ['scenes']), '');
    const cards = cardClipsOf(made.timeline);
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) expect(card.theme).toEqual(PINK);
  });

  it('gives each card the theme of its look in the layout preset, another one replacing the job’s', () => {
    const layoutPreset = sampleLayoutPreset();
    layoutPreset.parts.scenes!.results = [
      { ...layoutPreset.parts.scenes!.results[0]!, theme: { ...CLASSIC_THEME, accent: '#00ff00' } },
    ];
    const made = applyLayoutPresetToJob(
      sampleExportJob(),
      layoutPresetWithParts(layoutPreset, ['scenes']),
      '',
    );
    const accents = Object.fromEntries(
      cardClipsOf(made.timeline).map((card) => [card.scene, card.theme.accent]),
    );
    expect(accents).toEqual({
      playerCard: '#ff5fa2',
      beatmapCard: '#ff5fa2',
      results: '#00ff00',
    });
  });

  it('gives a vertical job the size of the layout preset, upright', () => {
    const job = sampleExportJob();
    job.timeline.shape = 'vertical';
    Object.assign(job.video, { width: 1080, height: 1920 });
    const { parts, ...rest } = sampleLayoutPreset();
    Object.assign(parts.export!.video, { width: 2560, height: 1440, fps: job.video.fps });
    const made = applyLayoutPresetToJob(job, { ...rest, parts: { export: parts.export! } }, '');
    expect(made.video).toMatchObject({ width: 1440, height: 2560 });
    expect(checkExportJob(made)).toBeNull();
  });

  it('pastes the theme part of a file made by an older version into every clip that has a theme', () => {
    const layoutPreset = {
      ...sampleLayoutPreset(),
      parts: { theme: { ...CLASSIC_THEME, accent: '#00ff00' } },
    };
    const made = applyLayoutPresetToJob(sampleExportJob(), layoutPreset, '');
    const clips = themedClipsOf(made.timeline);
    expect(clips.length).toBeGreaterThan(10);
    for (const clip of clips) expect(clip.theme.accent).toBe('#00ff00');
  });

  describe('the theme part of a file made by an older version, beside other parts', () => {
    const GREEN = { ...CLASSIC_THEME, accent: '#00ff00' } as ComponentTheme;
    const themes = (job: ReturnType<typeof sampleExportJob>) =>
      JSON.stringify(themedClipsOf(job.timeline).map((clip) => clip.theme));

    it('changes no theme when the parts carry none', () => {
      const base = sampleExportJob();
      const { skin, cursor } = sampleLayoutPreset().parts;
      const layoutPreset = {
        ...sampleLayoutPreset(),
        parts: { skin: skin!, cursor: cursor!, theme: GREEN },
      };
      expect(themes(applyLayoutPresetToJob(base, layoutPreset, ''))).toBe(themes(base));
      // As the dialogs hand it over: the parts chosen from a file that has more.
      const file = {
        ...sampleLayoutPreset(),
        parts: { ...sampleLayoutPreset().parts, theme: GREEN },
      };
      const some = layoutPresetWithParts(file, ['skin', 'cursor']);
      expect(themes(applyLayoutPresetToJob(base, some, ''))).toBe(themes(base));
    });

    it('goes into the clips the parts chosen do not bring when they carry a theme', () => {
      const file = {
        ...sampleLayoutPreset(),
        parts: { ...sampleLayoutPreset().parts, theme: GREEN },
      };
      const base = sampleExportJob();
      const elements = base.timeline.video.flatMap((track) =>
        track.clips.filter((clip) => clip.kind === 'element'),
      );
      expect(elements.length).toBeGreaterThan(0);
      const before = elements.map((clip) => clip.theme);
      // Tracks chosen: the job's elements were made from them and keep their themes; the failure
      // effect takes the theme of the file.
      const made = applyLayoutPresetToJob(base, layoutPresetWithParts(file, ['tracks']), '');
      const after = made.timeline.video
        .flatMap((track) => track.clips)
        .filter((clip) => clip.kind === 'element')
        .map((clip) => clip.theme);
      expect(after).toEqual(before);
      for (const clip of themedClipsOf(made.timeline).filter((c) => c.kind !== 'element')) {
        expect(clip.theme.accent).toBe('#00ff00');
      }
    });
  });
});

describe('layoutPresetWithParts', () => {
  it('keeps the parts chosen, and the files only with the layout', () => {
    const layoutPreset = layoutPresetWithAsset();
    const some = layoutPresetWithParts(layoutPreset, ['cursor', 'export', 'thumbnail' as never]);
    expect(Object.keys(some.parts)).toEqual(['cursor', 'export']);
    expect(some.assets).toEqual([]);
    expect(some.manifest).toEqual(layoutPreset.manifest);
    expect(checkLayoutPreset(some)).toBeNull();
    const all = layoutPresetWithParts(layoutPreset, LAYOUT_PRESET_PARTS);
    expect(all).toEqual(layoutPreset);
    // Nothing is shared.
    all.parts.scenes!.results[0]!.theme.accent = '#000000';
    expect(layoutPreset.parts.scenes!.results[0]!.theme.accent).toBe(SAMPLE_ACCENT);
  });
});

describe('the thumbnail part', () => {
  it('packs the pictures its elements show, and only with the part', () => {
    const layoutPreset = sampleLayoutPreset();
    const hash = 'f'.repeat(64);
    const picture = layoutPreset.parts.thumb!.layers.find((layer) => layer.type === 'image')!;
    Object.assign(picture, { source: { sha256: hash, type: 'png', name: 'me.png' } });
    layoutPreset.assets = [{ sha256: hash, type: 'png', name: 'me.png', bytes: 10, packed: true }];
    expect(checkLayoutPreset(layoutPreset)).toBeNull();
    expect(layoutPresetWithParts(layoutPreset, ['thumb']).assets).toEqual(layoutPreset.assets);
    expect(layoutPresetWithParts(layoutPreset, ['tracks', 'youtube']).assets).toEqual([]);
    expect(checkLayoutPreset(layoutPresetWithParts(layoutPreset, ['tracks']))).toBeNull();
  });
});

describe('applyLayoutPresetToJob', () => {
  it('gives the job every part of the layout preset', () => {
    const layoutPreset = sampleLayoutPreset();
    const base = sampleExportJob();
    base.video = { ...base.video, fps: layoutPreset.parts.export!.video.fps };
    const job = applyLayoutPresetToJob(base, layoutPreset, 'imported:some-skin');
    expect(checkExportJob(job)).toBeNull();
    // The time line is the job's own: its clips carry their looks; only the cards take the layout
    // preset's look of their kind (each with its own copy of the options).
    const cards = cardClipsOf(job.timeline);
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect({ styleId: card.styleId, options: card.options, theme: card.theme }).toEqual(
        layoutPreset.parts.scenes![card.scene]![0],
      );
    }
    expect(new Set(cards.map((card) => card.options)).size).toBe(cards.length);
    const own = sampleExportJob().timeline;
    for (const card of cardClipsOf(own)) {
      Object.assign(
        card,
        cards.find((made) => made.id === card.id),
      );
    }
    // The skin part is copied into the clips (checked below); the rest of the time line is the job's own.
    const { skin } = layoutPreset.parts;
    expect(job.timeline).toEqual(
      withPlayfieldSeed(own, seedOfSkinPart('imported:some-skin', skin!.gameplay)),
    );
    // The skin part is copied into every playfield clip and game sound clip, once.
    const gameplay = layoutPreset.parts.skin!.gameplay;
    const seed = seedOfSkinPart('imported:some-skin', gameplay);
    const playfields = playfieldClipsOf(job.timeline);
    expect(playfields.length).toBeGreaterThan(0);
    for (const clip of playfields) expect(clip.look).toEqual(seed.look);
    expect(new Set(playfields.map((clip) => clip.look)).size).toBe(playfields.length);
    const sounds = gameSoundClipsOf(job.timeline);
    expect(sounds.length).toBeGreaterThan(0);
    for (const clip of sounds) {
      expect(clip.ignoreBeatmapHitsounds).toBe(gameplay.ignoreBeatmapHitsounds);
    }
    expect(job.source.skipIntro).toBe(gameplay.skipIntro);
    expect(job.source.kind === 'auto' && job.source.cursor).toEqual(
      layoutPreset.parts.cursor!.auto,
    );
    expect(job.video).toEqual(layoutPreset.parts.export!.video);
    expect(job.output.fileNameTemplate).toBe('{player} - {title}');
  });

  it('lays what a look says of the picture under a card on what darkens it, as the studio does', () => {
    const behind = { dim: 0.3, blur: 5 };
    const layoutPreset = layoutPresetWithParts(sampleLayoutPreset(), ['scenes']);
    const mine = { dim: 0.9, blur: 9 };
    const laid = (own: boolean, set: boolean, said: typeof behind | undefined) => {
      const job = sampleExportJob();
      const card = cardClipsOf(job.timeline).find(({ scene }) => scene === 'results')!;
      const id = backgroundsOfCards(job.timeline).get(card.id);
      expect(id).toBeDefined();
      if (!own) {
        for (const track of job.timeline.video)
          track.clips = track.clips.filter((clip) => clip.id !== id);
      }
      if (set) card.behind = mine;
      const scenes = structuredClone(layoutPreset.parts.scenes!);
      for (const look of scenes.results) {
        delete look.behind;
        if (said !== undefined) look.behind = said;
      }
      const made = applyLayoutPresetToJob(job, { ...layoutPreset, parts: { scenes } }, 'unused');
      const clips = made.timeline.video.flatMap((track) => track.clips);
      const under = clips.find((clip) => clip.id === id);
      const { styleId, behind: on } = clips.find((clip) => clip.id === card.id) as typeof card;
      const style = sceneStyleTiming(styleId, [])!.background;
      const of = under?.kind === 'background' ? { dim: under.dim, blur: under.blur } : undefined;
      return { on, of, style: { dim: style.dim, blur: style.blur } };
    };
    expect(laid(true, false, behind)).toMatchObject({ on: undefined, of: behind });
    const silent = laid(true, false, undefined);
    expect(silent).toMatchObject({ on: undefined, of: silent.style });
    expect(laid(true, true, behind)).toMatchObject({ on: behind, of: silent.style });
    expect(laid(true, true, undefined)).toMatchObject({ on: mine, of: silent.style });
    expect(laid(false, false, behind)).toMatchObject({ on: behind, of: undefined });
    expect(laid(false, true, undefined).on).toEqual(mine);
    expect(laid(false, true, { dim: 0, blur: 0 }).on).toBeUndefined();
  });

  it('leaves the background clip of vertical results as their style has it, whatever they start with over a play', () => {
    const { parts, ...rest } = layoutPresetWithParts(sampleLayoutPreset(), ['scenes']);
    const start = { dim: 0, blur: 10 };
    const scenes = structuredClone(parts.scenes!);
    for (const look of scenes.results) look.behind = start;
    const under = (shape: 'horizontal' | 'vertical') => {
      const job = sampleExportJob();
      if (shape === 'vertical') {
        job.timeline.shape = shape;
        Object.assign(job.video, { width: 1080, height: 1920 });
      }
      const preset = layoutPresetOfShape({ ...rest, parts: { scenes } }, shape);
      const { timeline } = applyLayoutPresetToJob(job, preset, 'unused');
      const card = cardClipsOf(timeline).find(({ scene }) => scene === 'results')!;
      const own = backgroundsOfCards(timeline).get(card.id);
      const { dim, blur } = sceneStyleTiming(card.styleId, [])!.background;
      const clip = timeline.video.flatMap(({ clips }) => clips).find(({ id }) => id === own);
      return { clip, style: { dim, blur } };
    };
    const tall = under('vertical');
    expect(tall.style).not.toEqual(start);
    expect(tall.clip).toMatchObject(tall.style);
    expect(under('horizontal').clip).toMatchObject(start);
  });

  it('refuses a layout preset whose frame rate is not the job’s, as its time line is cut at the job’s frames', () => {
    const layoutPreset = sampleLayoutPreset();
    const job = sampleExportJob();
    job.video = { ...job.video, fps: layoutPreset.parts.export!.video.fps === 60 ? 30 : 60 };
    expect(() => applyLayoutPresetToJob(job, layoutPreset, 'imported:some-skin')).toThrow(
      /frame rate \(\d+ fps\) is not the job's \(\d+ fps\)/,
    );
    // The job is left as it was.
    expect(job.video.fps).toBe(layoutPreset.parts.export!.video.fps === 60 ? 30 : 60);
    // A layout preset without the export part leaves the job's video alone, whatever its rate.
    const withoutExport = layoutPresetWithParts(layoutPreset, ['skin']);
    expect(applyLayoutPresetToJob(job, withoutExport, 'unused').video).toEqual(job.video);
  });

  it('draws a scene in the pack the layout preset names when the job carries it, else in the default', () => {
    const pack = { id: 'example:playerCard.plain', version: '1.0.0', sha256: 'a'.repeat(64) };
    const options = { bar: false, colour: '#00ff00', size: 40 };
    const layoutPreset = sampleLayoutPreset();
    layoutPreset.parts.scenes!.playerCard = [{ styleId: pack.id, options, theme: CLASSIC_THEME }];
    layoutPreset.stylePacks = [pack];
    const parts = layoutPresetWithParts(layoutPreset, ['scenes']);
    const carrying = sampleJobWithScenePack('playerCard');
    const made = applyLayoutPresetToJob(carrying, parts, 'unused');
    for (const card of cardClipsOf(made.timeline).filter((c) => c.scene === 'playerCard')) {
      expect({ styleId: card.styleId, options: card.options }).toEqual({
        styleId: pack.id,
        options,
      });
    }
    expect(checkExportJob(made)).toBeNull();
    // A job that does not carry the pack has no way to draw it: the scene falls back to its default.
    const without = applyLayoutPresetToJob(sampleExportJob(), parts, 'unused');
    for (const card of cardClipsOf(without.timeline).filter((c) => c.scene === 'playerCard')) {
      expect(card.styleId).toBe('builtin:playerCard.arc');
    }
    expect(checkExportJob(without)).toBeNull();
  });

  it('gives a vertical job the cards of a horizontal layout preset in their vertical styles', () => {
    const vertical = 'example:playerCard.plain-vertical';
    const carrying = withScenePack(sampleExportJob(), 'playerCard', {}, { name: 'plain-vertical' });
    Object.assign(carrying.look.stylePacks[0]!.manifest, {
      formatVersion: 5,
      orientation: 'vertical',
      box: { width: 1080, height: 1920, resize: 'scale' },
    });
    const layoutPreset = sampleLayoutPreset();
    const options = { bar: false, colour: '#00ff00', size: 40 };
    layoutPreset.parts.scenes!.playerCard = [
      { styleId: 'example:playerCard.plain', options, theme: CLASSIC_THEME },
    ];
    const parts = layoutPresetWithParts(layoutPreset, ['scenes']);
    const looks = (job: typeof carrying) =>
      cardClipsOf(applyLayoutPresetToJob(job, parts, 'unused').timeline)
        .filter((card) => card.scene === 'playerCard')
        .map((card) => ({ styleId: card.styleId, options: card.options }));
    const horizontal = looks(carrying);
    expect(horizontal.length).toBeGreaterThan(0);
    for (const look of horizontal) expect(look.styleId).toBe('builtin:playerCard.arc');
    carrying.timeline.shape = 'vertical';
    for (const look of looks(carrying)) expect(look).toEqual({ styleId: vertical, options });
  });

  it('drops the pack only the replaced cards used, so the job still passes its check', () => {
    // The Player card of the job is in a pack; the layout preset's is a built-in style.
    const carrying = sampleJobWithScenePack('playerCard');
    expect(carrying.look.stylePacks).toHaveLength(1);
    const parts = layoutPresetWithParts(sampleLayoutPreset(), ['scenes']);
    const made = applyLayoutPresetToJob(carrying, parts, 'unused');
    expect(made.look.stylePacks).toEqual([]);
    expect(checkExportJob(made)).toBeNull();
    // The job given is as it was.
    expect(carrying.look.stylePacks).toHaveLength(1);
  });

  it('refuses, naming the card, a look that names a file the job does not carry', () => {
    const file = 'e'.repeat(64);
    const layoutPreset = sampleLayoutPreset();
    layoutPreset.parts.scenes!.results = [
      {
        styleId: 'example:results.plain',
        options: { size: 96, picture: file },
        theme: CLASSIC_THEME,
      },
    ];
    const parts = layoutPresetWithParts(layoutPreset, ['scenes']);
    const job = withScenePack(sampleExportJob(), 'results', {}, { picture: true });
    expect(() => applyLayoutPresetToJob(job, parts, 'unused')).toThrow(
      new RegExp(`card results.*${file}`),
    );
    // With the file in the job it is accepted.
    job.look.assets = [{ sha256: file, type: 'png', name: 'card.png' }];
    const made = applyLayoutPresetToJob(job, parts, 'unused');
    expect(made.look.assets.map((asset) => asset.sha256)).toEqual([file]);
    expect(checkExportJob(made)).toBeNull();
  });

  it('forgets which cards draw the play’s place when it gives the cards other looks, and keeps it otherwise', () => {
    const base = sampleReplayJob();
    base.placeCards = [cardClipsOf(base.timeline)[0]!.id];
    const withCards = layoutPresetWithParts(sampleLayoutPreset(), ['scenes']);
    const changed = applyLayoutPresetToJob(base, withCards, 'unused');
    expect(Object.hasOwn(changed, 'placeCards')).toBe(false);
    expect(checkExportJob(changed)).toBeNull();
    const cursorOnly = layoutPresetWithParts(sampleLayoutPreset(), ['cursor']);
    expect(applyLayoutPresetToJob(base, cursorOnly, 'unused').placeCards).toEqual(base.placeCards);
  });

  it('leaves what the layout preset lacks, and a replay its cursor', () => {
    const base = sampleReplayJob();
    const layoutPreset = layoutPresetWithParts(sampleLayoutPreset(), ['cursor']);
    expect(applyLayoutPresetToJob(base, layoutPreset, 'unused')).toEqual(base);
  });
});

describe('skinByName', () => {
  it('finds a skin by its name, in any case', () => {
    const skins = [
      { id: 'a', name: 'skin' },
      { id: 'b', name: 'Skin' },
    ];
    expect(skinByName(skins, 'Skin')?.id).toBe('b');
    expect(skinByName(skins, 'SKIN')?.id).toBe('a');
    expect(skinByName(skins, 'Other')).toBeNull();
  });
});

describe('layoutPresetChanges', () => {
  it('is empty for the same look, whatever the order of the keys', () => {
    const layoutPreset = sampleLayoutPreset();
    const reversed = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(reversed)
        : typeof value === 'object' && value !== null
          ? Object.fromEntries(
              Object.entries(value)
                .reverse()
                .map(([key, entry]) => [key, reversed(entry)]),
            )
          : value;
    expect(layoutPresetChanges(layoutPreset.parts, layoutPreset.parts, TRACKS_CONTEXT)).toEqual([]);
    expect(
      layoutPresetChanges(
        layoutPreset.parts,
        reversed(layoutPreset.parts) as typeof layoutPreset.parts,
        TRACKS_CONTEXT,
      ),
    ).toEqual([]);
  });

  it('says what changed, part by part', () => {
    const saved = sampleLayoutPreset().parts;
    const now = structuredClone(saved);
    const tracks = now.tracks!.video.filter((track) => 'clips' in track);
    tracks[1]!.clips[0]!.transform.rect = { x: 1, y: 2, width: 3, height: 4 };
    now.tracks!.video.splice(now.tracks!.video.indexOf(tracks.at(-1)!), 1);
    now.scenes!.playerCard[0]!.theme.accent = '#00ff00';
    now.scenes!.results = [{ ...saved.scenes!.playerCard[0]!, styleId: 'builtin:results.block' }];
    now.timeline!.intro.beatmapCard = { enabled: true, duration: 6000 };
    now.timeline!.failure.style = 'freeze';
    now.skin!.name = 'Another';
    now.skin!.gameplay.cursorSize = 1.5;
    now.skin!.gameplay.automaticCursorSize = !saved.skin!.gameplay.automaticCursorSize;
    now.cursor = { auto: { ...now.cursor!.auto, style: 'dancer' } };
    now.export!.video.fps = 60;
    now.timeline!.mix.master.volumeDb = -3;
    now.timeline!.mix.gameplay.stems.hitsoundsDb = -2;
    now.thumb = applyStyle(now.thumb!, 'builtin:thumbnail.arc', { dim: 50 });
    now.thumb.theme.accent = '#00ff00';
    now.thumb.layers.push(newElement('text', 'user-9', 'Note'));
    // Values typed for one play are not part of a layout preset: this is no change.
    now.thumb.fields = { player: { kind: 'manual', value: 'Someone' } };
    now.youtube!.title = 'x';
    expect(layoutPresetChanges(saved, now, TRACKS_CONTEXT)).toEqual([
      { part: 'scenes', label: 'Player card theme', from: '', to: 'changed' },
      { part: 'scenes', label: 'Results', from: 'Arc', to: 'Block' },
      { part: 'timeline', label: 'Beatmap card', from: 'off', to: '6 s' },
      { part: 'timeline', label: 'Failure screen', from: 'classic', to: 'freeze' },
      { part: 'timeline', label: 'Hit sounds level', from: '0 dB', to: '-2 dB' },
      { part: 'timeline', label: 'Master volume', from: '0 dB', to: '-3 dB' },
      {
        part: 'tracks',
        label: 'Elements & tracks',
        from: '',
        to: '1 track changed, 1 taken out',
      },
      { part: 'skin', label: 'Skin', from: 'Some Skin', to: 'Another' },
      { part: 'skin', label: 'Cursor size', from: '1.2', to: '1.5' },
      { part: 'skin', label: 'Follow circle size', from: 'off', to: 'on' },
      { part: 'cursor', label: 'Auto cursor', from: 'natural', to: 'dancer' },
      { part: 'export', label: 'Frame rate', from: '30', to: '60' },
      { part: 'thumb', label: 'Thumbnail style options', from: '', to: 'changed' },
      { part: 'thumb', label: 'Thumbnail theme', from: '', to: 'changed' },
      { part: 'thumb', label: 'Thumbnail', from: '', to: '1 element added' },
      { part: 'youtube', label: 'YouTube title', from: '', to: 'changed' },
    ]);
  });

  it('counts only the parts the layout preset has', () => {
    const saved = layoutPresetWithParts(sampleLayoutPreset(), ['export']).parts;
    const { skin: _skin, ...now } = sampleLayoutPreset().parts;
    expect(layoutPresetChanges(saved, now, TRACKS_CONTEXT)).toEqual([]);
  });
});

describe('assetTypeOfBytes', () => {
  const bytes = (...values: (number | string)[]) =>
    new Uint8Array(
      values.flatMap((value) =>
        typeof value === 'string' ? [...value].map((c) => c.charCodeAt(0)) : [value],
      ),
    );
  it('tells each kind by its first bytes', () => {
    expect(assetTypeOfBytes(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a))).toBe('png');
    expect(assetTypeOfBytes(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg');
    expect(assetTypeOfBytes(bytes('RIFF', 0, 0, 0, 0, 'WEBP'))).toBe('webp');
    expect(assetTypeOfBytes(bytes('RIFF', 0, 0, 0, 0, 'WAVE'))).toBe('wav');
    expect(assetTypeOfBytes(bytes('RIFF', 0, 0, 0, 0, 'AVI '))).toBeNull();
    expect(assetTypeOfBytes(bytes('GIF89a'))).toBe('gif');
    expect(assetTypeOfBytes(bytes('GIF87a'))).toBe('gif');
    expect(assetTypeOfBytes(bytes(0, 0, 0, 0x20, 'ftypisom'))).toBe('mp4');
    expect(assetTypeOfBytes(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe('webm');
    expect(assetTypeOfBytes(bytes('<svg'))).toBeNull();
    expect(assetTypeOfBytes(bytes(0x89, 'PN'))).toBeNull();
  });
});
