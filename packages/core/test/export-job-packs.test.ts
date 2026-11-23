import { describe, expect, it } from 'vitest';
import {
  sampleExportJob,
  sampleJobWithScenePack,
  withScenePack,
} from '../../../test-support/export-job.ts';
import { checkExportJob, validateStylePack } from '../src/index.ts';
import type { ExportJob, InstalledStylePack } from '../src/index.ts';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import { examplePack } from './style-pack-fixtures.ts';

const SHA = 'a'.repeat(64);

/** The combo clip of a job's time line. */
function comboClip(job: ExportJob): ElementClip {
  return job.timeline.video
    .flatMap((track) => track.clips)
    .find((clip): clip is ElementClip => clip.kind === 'element' && clip.type === 'combo')!;
}

/** The sample job with its combo in the pop counter pack. */
function jobWithPack(): ExportJob {
  const job = sampleExportJob();
  const manifest = { ...examplePack('combo-pop') };
  const result = validateStylePack(manifest, ['style.json']);
  if (!result.ok) throw new Error('the example is not sound');
  const pack: InstalledStylePack = { sha256: SHA, manifest, needs: result.pack.needs };
  const combo = comboClip(job);
  combo.styleId = manifest.id;
  combo.options = {
    size: 64,
    colour: 'text',
    font: 'numbers',
    pop: 1.2,
    popMs: 150,
    breakColour: '#ff6b78',
    label: true,
  };
  job.look.stylePacks = [pack];
  return job;
}

describe('the style packs of an export job', () => {
  it('accepts a job whose layout uses an installed pack, and no pack when none is used', () => {
    expect(checkExportJob(jobWithPack())).toBeNull();
    expect(checkExportJob(sampleExportJob())).toBeNull();
  });

  it('refuses a style that no pack of the job gives', () => {
    const job = jobWithPack();
    job.look.stylePacks = [];
    expect(checkExportJob(job)).toMatch(/^timeline\.video\[\d+\]\.clips\[0\]\.styleId/);
  });

  it('refuses a pack the layout does not use', () => {
    const job = sampleExportJob();
    job.look.stylePacks = jobWithPack().look.stylePacks;
    expect(checkExportJob(job)).toBe(
      'look.stylePacks must be only packs the clips or the scenes use (example:combo.pop is not used)',
    );
  });

  it('refuses a pack that is not sound, as strictly as an install does', () => {
    const job = jobWithPack();
    (job.look.stylePacks[0]!.manifest.root[0] as Record<string, unknown>).text = '{nothing}';
    expect(checkExportJob(job)).toMatch(
      /^look\.stylePacks\[0\]\.manifest must be a sound style pack/,
    );
    const other = jobWithPack();
    (other.look.stylePacks[0]!.manifest as unknown as Record<string, unknown>).extra = 1;
    expect(checkExportJob(other)).toMatch(/must be a sound style pack \(extra: is not a property/);
  });

  it('refuses needs that are not what the pack reads, a bad hash, a stray field and a repeated pack', () => {
    const needs = jobWithPack();
    needs.look.stylePacks[0]!.needs = ['online'];
    expect(checkExportJob(needs)).toMatch(/^look\.stylePacks\[0\]\.needs must be/);
    const hash = jobWithPack();
    hash.look.stylePacks[0]!.sha256 = 'ABC';
    expect(checkExportJob(hash)).toMatch(/^look\.stylePacks\[0\]\.sha256/);
    const stray = jobWithPack();
    (stray.look.stylePacks[0] as unknown as Record<string, unknown>).path = '/etc';
    expect(checkExportJob(stray)).toBe('look.stylePacks[0].path must be no such field');
    const twice = jobWithPack();
    twice.look.stylePacks.push({ ...twice.look.stylePacks[0]!, sha256: 'b'.repeat(64) });
    expect(checkExportJob(twice)).toMatch(/^look\.stylePacks\[1\]\.manifest\.id/);
  });

  it('refuses a list that is not one, entries that are not objects and a manifest that is not an object', () => {
    const job = jobWithPack();
    (job.look as unknown as Record<string, unknown>).stylePacks = 'x';
    expect(checkExportJob(job)).toMatch(/^look\.stylePacks/);
    const entry = jobWithPack();
    (entry.look.stylePacks as unknown[])[0] = 5;
    expect(checkExportJob(entry)).toMatch(/^look\.stylePacks\[0\]/);
    const manifest = jobWithPack();
    (manifest.look.stylePacks[0] as unknown as Record<string, unknown>).manifest = null;
    expect(checkExportJob(manifest)).toMatch(/^look\.stylePacks\[0\]\.manifest/);
  });

  it("refuses a clip with a pack style whose options are not the pack's", () => {
    const job = jobWithPack();
    const combo = comboClip(job);
    combo.options = { ...combo.options, popMs: 5 };
    expect(checkExportJob(job)).toMatch(/^timeline\.video\[\d+\]\.clips\[0\]\.options/);
  });
});

const jobWithScenePack = (options: Record<string, number | string | boolean> = {}): ExportJob =>
  sampleJobWithScenePack('playerCard', options);

describe('the style packs of a job’s scenes', () => {
  it('accepts a job whose scene is drawn in an installed pack', () => {
    expect(checkExportJob(jobWithScenePack())).toBeNull();
  });

  it('refuses a scene style that no pack of the job gives', () => {
    const job = jobWithScenePack();
    job.look.stylePacks = [];
    expect(checkExportJob(job)).toBe(
      'look.scenes.playerCard.styleId must be a style of the playerCard scene',
    );
  });

  it('refuses a pack of a scene that no scene uses, and a scene pack in the wrong scene', () => {
    const unused = jobWithScenePack();
    unused.look.scenes.playerCard = sampleExportJob().look.scenes.playerCard;
    expect(checkExportJob(unused)).toBe(
      'look.stylePacks must be only packs the clips or the scenes use (example:playerCard.plain is not used)',
    );
    const wrong = jobWithScenePack();
    wrong.look.scenes.results = { ...wrong.look.scenes.playerCard };
    expect(checkExportJob(wrong)).toBe(
      'look.scenes.results.styleId must be a style of the results scene',
    );
  });

  it('refuses options that are not the pack’s, as for an element', () => {
    expect(checkExportJob(jobWithScenePack({ size: 1 }))).toBe(
      'look.scenes.playerCard.options.size must be a valid number option',
    );
    const missing = jobWithScenePack();
    Reflect.deleteProperty(missing.look.scenes.playerCard.options, 'bar');
    expect(checkExportJob(missing)).toBe('look.scenes.playerCard.options.bar must be present');
  });

  it('does not trip over a scenes field that is not one', () => {
    for (const scenes of [null, 'x', 5, { playerCard: 5 }, { playerCard: null }]) {
      const job = sampleExportJob();
      (job.look as unknown as Record<string, unknown>).scenes = scenes;
      expect(checkExportJob(job)).toMatch(/^look\.scenes/);
      // With a pack in the job that the scenes would have to use, the packs' check says so.
      job.look.stylePacks = jobWithScenePack().look.stylePacks;
      expect(checkExportJob(job)).toMatch(/^look\.(scenes|stylePacks)/);
    }
  });
});

describe('the files of a job’s scene cards', () => {
  const PICTURE = 'c'.repeat(64);
  const jobWithPicture = (file = PICTURE): ExportJob =>
    withScenePack(sampleExportJob(), 'results', { picture: file }, { picture: true });

  it('lists the file a card’s asset option names, as a layout element’s', () => {
    const job = jobWithPicture();
    expect(checkExportJob(job)).toBe(
      `look.assets must be a list with every file the job uses (${PICTURE} is missing)`,
    );
    job.look.assets = [{ sha256: PICTURE, type: 'png', name: 'card.png' }];
    expect(checkExportJob(job)).toBeNull();
  });

  it('needs no file while the option names none, and refuses a kind the option does not take', () => {
    expect(checkExportJob(jobWithPicture(''))).toBeNull();
    const video = jobWithPicture();
    video.look.assets = [{ sha256: PICTURE, type: 'mp4', name: 'card.mp4' }];
    expect(checkExportJob(video)).toBe(
      'look.assets[0].type must be a kind of file its option takes',
    );
  });

  it('refuses a file that nothing uses once the card names another', () => {
    const job = jobWithPicture();
    job.look.assets = [{ sha256: PICTURE, type: 'png', name: 'card.png' }];
    job.look.scenes.results.options = { ...job.look.scenes.results.options, picture: '' };
    expect(checkExportJob(job)).toBe(
      'look.assets[0] must be a file a clip, a scene or a sound clip uses',
    );
  });
});
