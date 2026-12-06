import { describe, expect, it } from 'vitest';
import {
  sampleExportJob,
  sampleJobWithScenePack,
  withScenePack,
} from '../../../test-support/export-job.ts';
import { builtinSceneChoices, checkExportJob, validateStylePack } from '../src/index.ts';
import type { ExportJob, InstalledStylePack } from '../src/index.ts';
import { cardClipsOf } from '../src/edit/card-look.ts';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import type { SceneKind } from '../src/scene-kinds.ts';
import { examplePack } from './style-pack-fixtures.ts';

/** A format version later than any this program reads. */
const NEWER_FORMAT_VERSION = 99;

const SHA = 'a'.repeat(64);

/** The cards of `scene` on a job's time line. */
function cardsOf(job: ExportJob, scene: SceneKind) {
  return cardClipsOf(job.timeline).filter((card) => card.scene === scene);
}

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
      'look.stylePacks must be only packs the clips use (example:combo.pop is not used)',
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

  it('refuses a pack newer than this version for its version alone', () => {
    const job = jobWithPack();
    const manifest = job.look.stylePacks[0]!.manifest as unknown as Record<string, unknown>;
    manifest.formatVersion = NEWER_FORMAT_VERSION;
    manifest.motion = { speed: 2 };
    expect(checkExportJob(job)).toBe(
      'look.stylePacks[0].manifest must be a sound style pack (formatVersion: This style pack needs a newer version of osu-replay-director)',
    );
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

describe('the style packs of a job’s cards', () => {
  it('accepts a job whose card is drawn in an installed pack', () => {
    expect(checkExportJob(jobWithScenePack())).toBeNull();
  });

  it('carries the pack of the card clips, not of a look kept for new cards', () => {
    const job = jobWithScenePack();
    expect(Object.keys(job.look)).not.toContain('scenes');
    expect(cardsOf(job, 'playerCard').map((card) => card.styleId)).toEqual([
      'example:playerCard.plain',
    ]);
  });

  it('refuses a card style that no pack of the job gives', () => {
    const job = jobWithScenePack();
    job.look.stylePacks = [];
    expect(checkExportJob(job)).toMatch(
      /^timeline\.video\[\d+\]\.clips\[\d+\]\.styleId must be a style this version has/,
    );
  });

  it('refuses a pack that no clip uses, and a card pack in the wrong scene', () => {
    const unused = jobWithScenePack();
    for (const card of cardsOf(unused, 'playerCard')) {
      card.styleId = 'builtin:playerCard.arc';
      card.options = {};
    }
    expect(checkExportJob(unused)).toBe(
      'look.stylePacks must be only packs the clips use (example:playerCard.plain is not used)',
    );
    const wrong = jobWithScenePack();
    cardsOf(wrong, 'results')[0]!.styleId = 'example:playerCard.plain';
    expect(checkExportJob(wrong)).toMatch(/\.styleId must be a style of results$/);
  });

  it('holds each card to its own style: two cards of one scene may differ', () => {
    const job = jobWithScenePack();
    const [first] = cardsOf(job, 'playerCard');
    const track = job.timeline.video.find((entry) => entry.clips.includes(first!))!;
    track.clips.push({ ...structuredClone(first!), id: 'second-card', start: 90_000 });
    // The copy draws in the pack too, so it is a second card in the same look.
    expect(checkExportJob(job)).toBeNull();
    Object.assign(cardsOf(job, 'playerCard')[1]!, builtinSceneChoices().playerCard);
    expect(checkExportJob(job)).toBeNull();
  });

  it('refuses options that are not the pack’s, as for an element', () => {
    expect(checkExportJob(jobWithScenePack({ size: 1 }))).toMatch(
      /\.options\.size must be a valid number option$/,
    );
    const missing = jobWithScenePack();
    Reflect.deleteProperty(cardsOf(missing, 'playerCard')[0]!.options, 'bar');
    expect(checkExportJob(missing)).toMatch(/\.options\.bar must be present$/);
  });
});

describe('the files of a job’s scene cards', () => {
  const PICTURE = 'c'.repeat(64);
  const jobWithPicture = (file = PICTURE): ExportJob =>
    withScenePack(sampleExportJob(), 'results', { picture: file }, { picture: true });

  it('lists the file a card’s asset option names, as a layout element’s', () => {
    const job = jobWithPicture();
    // The card is checked with the time line: the job must list the file it names.
    expect(checkExportJob(job)).toMatch(
      /^timeline\.video\[\d+\]\.clips\[\d+\]\.options must be a file of the job's assets/,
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
    const [card] = cardsOf(job, 'results');
    card!.options = { ...card!.options, picture: '' };
    expect(checkExportJob(job)).toBe('look.assets[0] must be a file a clip or a sound clip uses');
  });
});
