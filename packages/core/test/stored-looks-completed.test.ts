/**
 * What a file of the current format stores keeps every look whole, so a built-in look that lacks
 * an option was stored before the option existed and is read as it was drawn then (`showMods` of
 * the beatmap card: off). The format 2 samples are what version 0.3.0 wrote: a project, a layout
 * preset and (made here) an export job with a beatmap card that has no `Show mods`. Reading them
 * completes the looks in memory and leaves a look that has the option as it is.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { cardClipsOf } from '../src/edit/card-look.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import {
  packStyleDefinition,
  parseExportJob,
  readLayoutPresetJson,
  registryWithPacks,
  resolveOptions,
  validateStylePack,
} from '../src/index.ts';
import type { StylePackManifest } from '../src/index.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { projectWithAddedOptions } from '../src/stored-looks/added-options.ts';
import { presetToLookFolder } from '../src/style-folders/layout-convert.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { ONLINE, cardFrame, lookOfCard } from './card-fixtures.ts';

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

const sample = (name: string): Json =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`./fixtures/format-2/${name}`, import.meta.url)), 'utf-8'),
  ) as Json;

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * `value` with `Shown as` and `Exit` in every look that has them, so that what is read lacks
 * `Show mods` alone (country-as-stored.test.ts and card-exit-stored.test.ts read looks without
 * them).
 */
function withOtherAdded(value: Json): Json {
  const complete = (entry: unknown): void => {
    if (typeof entry !== 'object' || entry === null) return;
    const { styleId, options } = entry as Json;
    const has = (key: string) =>
      BUILTIN_STYLES.get(styleId)?.options.some((spec) => spec.key === key);
    if (has('countryAs')) options.countryAs = 'code';
    if (has('exit')) options.exit = 'fade';
    for (const part of Object.values(entry)) complete(part);
  };
  const made = copy(value);
  complete(made);
  return made;
}

/** The card clips of a stored project's time line, by scene. */
function cardsOf(project: Json, scene: string): Json[] {
  return (project.timeline.video as Json[])
    .flatMap((track) => track.clips as Json[])
    .filter((clip) => clip.kind === 'scene' && clip.scene === scene);
}

const boardsOf = (project: Json): Json[] =>
  (project.timeline.video as Json[])
    .flatMap((track) => track.clips as Json[])
    .filter((clip) => clip.type === 'leaderboard');

describe('a project of the current format', () => {
  const stored = withOtherAdded(sample('project.json').project as Json);

  it('has the beatmap cards of its clips and its scenes read without chips', () => {
    expect(cardsOf(stored, 'beatmapCard')[0]!.options).not.toHaveProperty('showMods');
    const read = projectWithAddedOptions(stored, BUILTIN_STYLES) as Json;
    const clips = cardsOf(read, 'beatmapCard');
    expect(clips.length).toBeGreaterThan(0);
    for (const clip of clips) expect(clip.options).toMatchObject({ showMods: false });
    for (const choice of read.scenes.beatmapCard as Json[]) {
      expect(choice.options).toMatchObject({ showMods: false });
    }
  });

  it('changes nothing else: the other cards and every other clip are the very objects', () => {
    const read = projectWithAddedOptions(stored, BUILTIN_STYLES) as Json;
    for (const scene of ['results', 'playerCard']) {
      expect(cardsOf(read, scene)).toEqual(cardsOf(stored, scene));
      expect(cardsOf(read, scene)[0]!.options).not.toHaveProperty('showMods');
    }
    const others = (project: Json) =>
      (project.timeline.video as Json[])
        .flatMap((track) => track.clips as Json[])
        .filter((clip) => !(clip.kind === 'scene' && clip.scene === 'beatmapCard'))
        .filter((clip) => clip.type !== 'leaderboard');
    expect(others(read)).toEqual(others(stored));
    expect(read.timeline.audio).toBe(stored.timeline.audio);
  });

  it('draws the beatmap card as the card drew before the option', () => {
    const read = projectWithAddedOptions(stored, BUILTIN_STYLES) as Json;
    const clip = cardsOf(read, 'beatmapCard')[0]!;
    const { values } = resolveOptions(BUILTIN_STYLES.get(clip.styleId)!.options, clip.options);
    expect(values.showMods).toBe(false);
    const manifest = CARD_MANIFESTS.find((entry) => entry.id === clip.styleId)!;
    const { theme } = lookOfCard(manifest.id);
    const at = manifest.scene!.settle!;
    const drawn = (options: Record<string, boolean | string>) =>
      JSON.stringify(cardFrame(manifest, ONLINE, options, at, theme));
    expect(drawn(values as Record<string, boolean | string>)).toBe(drawn({ showMods: false }));
    expect(drawn({})).not.toBe(drawn({ showMods: false }));
  });

  it('keeps a look that has the option on, and gives the same object back when nothing lacks it', () => {
    const edited = copy(stored);
    for (const clip of cardsOf(edited, 'beatmapCard')) clip.options.showMods = true;
    for (const choice of edited.scenes.beatmapCard as Json[]) choice.options.showMods = true;
    for (const clip of boardsOf(edited)) clip.options.scoresFrom = 'osuWebsite';
    const read = projectWithAddedOptions(edited, BUILTIN_STYLES);
    expect(read).toBe(edited);
    expect(projectWithAddedOptions(read, BUILTIN_STYLES)).toBe(read);
    // A completed project is complete: reading it again changes nothing.
    const once = projectWithAddedOptions(stored, BUILTIN_STYLES);
    expect(projectWithAddedOptions(once, BUILTIN_STYLES)).toBe(once);
  });

  it('leaves a beatmap card in the look of an installed style pack as it was stored', () => {
    const manifest = scenePackManifest('beatmapCard') as unknown as StylePackManifest;
    const checked = validateStylePack(structuredClone(manifest), ['style.json']);
    if (!checked.ok) throw new Error('the made-up pack is not sound');
    const styles = registryWithPacks(BUILTIN_STYLES, [
      packStyleDefinition(manifest, checked.pack.needs, 'a'.repeat(64)),
    ]);
    const edited = copy(stored);
    const own = { bar: true, colour: '#ff5050', size: 96 };
    for (const clip of cardsOf(edited, 'beatmapCard')) {
      clip.styleId = manifest.id;
      clip.options = { ...own };
    }
    for (const choice of edited.scenes.beatmapCard as Json[]) {
      choice.styleId = manifest.id;
      choice.options = { ...own };
    }
    const read = projectWithAddedOptions(edited, styles) as Json;
    cardsOf(read, 'beatmapCard').forEach((clip, at) => {
      expect(clip).toBe(cardsOf(edited, 'beatmapCard')[at]);
      expect(clip.options).toEqual(own);
    });
    expect(read.scenes.beatmapCard).toBe(edited.scenes.beatmapCard);
  });

  it('does not change the value it was given, and lets what is not a project through', () => {
    const before = JSON.stringify(stored);
    projectWithAddedOptions(stored, BUILTIN_STYLES);
    expect(JSON.stringify(stored)).toBe(before);
    for (const value of [null, 'text', 7, [], { timeline: 3 }, { timeline: { video: 'x' } }]) {
      expect(() => projectWithAddedOptions(value, BUILTIN_STYLES)).not.toThrow();
    }
  });
});

describe('a layout preset of the current format', () => {
  const json = (value: Json) => JSON.stringify(value);

  it('has its beatmap card read without chips, and is not an upgraded one', () => {
    const read = readLayoutPresetJson(json(sample('layout-preset.json')));
    if (!('layoutPreset' in read)) throw new Error(read.error);
    expect(read.upgraded).toBe(false);
    for (const look of read.layoutPreset.parts.scenes!.beatmapCard) {
      expect(look.options).toMatchObject({ showMods: false });
    }
    expect(read.layoutPreset.parts.scenes!.results[0]!.options).not.toHaveProperty('showMods');
  });

  it('keeps a look that has the option on', () => {
    const edited = sample('layout-preset.json');
    edited.parts.scenes.beatmapCard[0].options.showMods = true;
    const read = readLayoutPresetJson(json(edited));
    if (!('layoutPreset' in read)) throw new Error(read.error);
    expect(read.layoutPreset.parts.scenes!.beatmapCard[0]!.options).toMatchObject({
      showMods: true,
    });
  });
});

describe('an export job of the current format', () => {
  function jobWithoutOption(): Json {
    const job = copy(sampleExportJob()) as unknown as Json;
    const cards = cardClipsOf(job.timeline as EditTimeline).filter(
      (clip) => clip.scene === 'beatmapCard',
    );
    expect(cards.length).toBeGreaterThan(0);
    for (const clip of cards) delete (clip.options as Record<string, unknown>).showMods;
    return job;
  }
  const beatmapCards = (job: Json) =>
    cardClipsOf(job.timeline as EditTimeline).filter((clip) => clip.scene === 'beatmapCard');

  it('draws a beatmap card that lacks the option without chips', () => {
    const parsed = parseExportJob(jobWithoutOption());
    if (!('job' in parsed)) throw new Error(parsed.error);
    for (const clip of beatmapCards(parsed.job as unknown as Json)) {
      expect(clip.options).toMatchObject({ showMods: false });
    }
  });

  it('keeps a card that has the option, and the very job when nothing lacks it', () => {
    const job = copy(sampleExportJob());
    expect(beatmapCards(job as unknown as Json)[0]!.options).toMatchObject({ showMods: true });
    const parsed = parseExportJob(job);
    if (!('job' in parsed)) throw new Error(parsed.error);
    expect(parsed.job).toBe(job);
    expect(beatmapCards(parsed.job as unknown as Json)[0]!.options).toMatchObject({
      showMods: true,
    });
  });
});

describe('a leaderboard of 0.3.0, which stored `website` whether or not anybody chose it', () => {
  const stored = sample('project.json').project as Json;
  const read = (options: Json, styleId?: string): Json => {
    const edited = copy(stored);
    for (const clip of boardsOf(edited)) {
      clip.options = { ...clip.options, ...options };
      if (styleId !== undefined) clip.styleId = styleId;
    }
    return boardsOf(projectWithAddedOptions(edited, BUILTIN_STYLES) as Json)[0]!.options as Json;
  };

  it('is read as one nobody chose a source for, the rest of its options as they were', () => {
    const [before] = boardsOf(stored);
    expect(before!.options.scoresFrom).toBe('website');
    const { scoresFrom: _gone, ...rest } = before!.options;
    expect(read({})).toEqual(rest);
    // Whatever style it is in, one that is not installed too, and what waits for another version.
    expect(read({}, 'someone:board')).not.toHaveProperty('scoresFrom');
    expect(read({ zKeptScoresFrom: 'website' })).toEqual(rest);
  });

  it.each(['osuWebsite', 'local', 'both'])('keeps the choice %s', (scoresFrom) => {
    expect(read({ scoresFrom }).scoresFrom).toBe(scoresFrom);
  });

  it('is read so in a layout preset', () => {
    const text = JSON.stringify(sample('layout-preset.json'));
    expect(text).toContain('"scoresFrom":"website"');
    const preset = readLayoutPresetJson(text);
    if (!('layoutPreset' in preset)) throw new Error(preset.error);
    expect(preset.upgraded).toBe(false);
    expect(JSON.stringify(preset.layoutPreset)).not.toContain('scoresFrom');
  });

  it('is read so in the layout.json of a look folder', () => {
    const board = (scoresFrom: string) => {
      const { layout } = presetToLookFolder(builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!));
      const json = copy(layout);
      json.elements.leaderboard = {
        style: 'builtin:leaderboard.arc',
        options: { scoresFrom, order: 'score' },
      };
      const file = readLayoutFile(json);
      expect(file.problems).toEqual([]);
      return file.layout!.elements.leaderboard!.options;
    };
    expect(board('website')).toEqual({ order: 'score' });
    expect(board('osuWebsite')).toEqual({ scoresFrom: 'osuWebsite', order: 'score' });
  });

  it.each([
    ['said so', { scoresFrom: 'website' }, 'osuWebsite'],
    ['said nothing', {}, 'osuWebsite'],
    ['named another', { scoresFrom: 'osuWebsite' }, 'osuWebsite'],
  ])('lists the website’s scores in an export job that %s', (_, options, want) => {
    const job = copy(sampleExportJob()) as unknown as Json;
    expect(boardsOf(job).length).toBeGreaterThan(0);
    for (const clip of boardsOf(job)) {
      delete clip.options.scoresFrom;
      Object.assign(clip.options, options);
    }
    const parsed = parseExportJob(job);
    if (!('job' in parsed)) throw new Error(parsed.error);
    for (const clip of boardsOf(parsed.job as unknown as Json)) {
      expect(clip.options.scoresFrom).toBe(want);
    }
  });
});
