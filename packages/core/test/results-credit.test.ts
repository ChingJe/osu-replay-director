/**
 * The credit line of the results cards: a new card has it, a card stored before the option
 * existed (in a project, a layout preset, the settings or an export job) does not, so that it
 * still draws as it did when it was stored.
 */
import { describe, expect, it } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { cardClipsOf } from '../src/edit/card-look.ts';
import { resolveClipLooks } from '../src/edit/resolve-clip-looks.ts';
import { resolveStoredOptions } from '../src/edit/stored-options.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinSceneChoices, resolveSceneLooks } from '../src/scenes/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { checkExportJob, parseExportJob } from '../src/index.ts';
import type { ExportJob } from '../src/index.ts';
import { ONLINE, byId, cardFrame } from './card-fixtures.ts';
import { CHECKED_LOOKS } from './card-fixtures.ts';

const RESULTS = BUILTIN_STYLES.stylesOf('results');
/** The options a results card stored before the credit existed has. */
const BEFORE = { accent: 'accent', topPlays: true, ppSource: true };

describe('the credit option of the results cards', () => {
  it.each(RESULTS.map((style) => style.id))('%s has it, on for a new card', (id) => {
    const style = BUILTIN_STYLES.get(id)!;
    expect(style.options.find((option) => option.key === 'credit')).toMatchObject({
      kind: 'boolean',
      label: 'Credit',
      default: true,
    });
    expect(builtinSceneChoices().results.options.credit).toBe(true);
  });

  it.each(CARD_MANIFESTS.filter((manifest) => manifest.type === 'results'))(
    '$id draws the line bottom left, as the pp source on the right, and only when it is on',
    (manifest) => {
      const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
      const frame = (options: Record<string, boolean>) =>
        cardFrame(manifest, ONLINE, options, manifest.scene!.natural, theme);
      const credit = byId(frame({}), 'credit');
      const source = byId(frame({}), 'source');
      expect(credit).toBeDefined();
      expect(credit!.x).toBe(80);
      expect(credit!.y).toBe(source!.y);
      expect(credit!.node).toMatchObject({ align: 'left' });
      expect(byId(frame({ credit: false }), 'credit')).toBeUndefined();
      // Neither option changes the other.
      expect(byId(frame({ credit: false }), 'source')).toBeDefined();
      expect(byId(frame({ ppSource: false }), 'credit')).toBeDefined();
    },
  );
});

describe('a results card stored without the credit option', () => {
  it.each(RESULTS.map((style) => style.id))('%s is read without the line', (id) => {
    const style = BUILTIN_STYLES.get(id)!;
    expect(resolveStoredOptions(style, BEFORE).values.credit).toBe(false);
    expect(resolveStoredOptions(style, {}).values.credit).toBe(false);
    expect(resolveStoredOptions(style, { ...BEFORE, credit: true }).values.credit).toBe(true);
    expect(resolveStoredOptions(style, { ...BEFORE, credit: false }).values.credit).toBe(false);
  });

  it('is kept without it by the looks of a project or a layout preset', () => {
    const { scenes } = resolveSceneLooks(
      {
        ...Object.fromEntries(
          Object.entries(builtinSceneChoices()).map(([kind, choice]) => [kind, [choice]]),
        ),
        results: [{ styleId: 'builtin:results.block', options: BEFORE }],
      } as never,
      BUILTIN_STYLES,
    );
    expect(scenes.results[0]!.options.credit).toBe(false);
  });

  it('is kept without it on the time line of a project', () => {
    const job = sampleExportJob();
    const card = cardClipsOf(job.timeline).find((clip) => clip.scene === 'results')!;
    card.options = { ...BEFORE };
    const { timeline } = resolveClipLooks(job.timeline, BUILTIN_STYLES);
    expect(cardClipsOf(timeline).find((clip) => clip.scene === 'results')!.options.credit).toBe(
      false,
    );
  });

  it('is read from an export job as it was queued, without the line', () => {
    const job = sampleExportJob();
    const card = cardClipsOf(job.timeline).find((clip) => clip.scene === 'results')!;
    card.options = { ...BEFORE };
    expect(checkExportJob(job)).toMatch(/\.options\.credit must be present$/);
    const parsed = parseExportJob(job);
    expect('job' in parsed).toBe(true);
    const read = (parsed as { job: ExportJob }).job;
    expect(
      cardClipsOf(read.timeline).find((clip) => clip.scene === 'results')!.options.credit,
    ).toBe(false);
    expect(checkExportJob(read)).toBeNull();
  });
});

describe('the built-in layout presets', () => {
  it('give their results card the line', () => {
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      const { scenes } = resolveSceneLooks(preset.parts.scenes, BUILTIN_STYLES);
      expect(scenes.results[0]!.options.credit, preset.id).toBe(true);
    }
  });
});
