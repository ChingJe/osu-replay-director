import { describe, expect, it } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { checkExportJob, validateStylePack } from '../src/index.ts';
import type { ExportJob, InstalledStylePack, PlacedElement } from '../src/index.ts';
import { examplePack } from './style-pack-fixtures.ts';

const SHA = 'a'.repeat(64);

/** The sample job with its combo in the pop counter pack. */
function jobWithPack(): ExportJob {
  const job = sampleExportJob();
  const manifest = { ...examplePack('combo-pop') };
  const result = validateStylePack(manifest, ['style.json']);
  if (!result.ok) throw new Error('the example is not sound');
  const pack: InstalledStylePack = { sha256: SHA, manifest, needs: result.pack.needs };
  const combo = job.look.layout.elements.find(
    (element) => element.type === 'combo',
  ) as PlacedElement;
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
    expect(checkExportJob(job)).toMatch(/^look\.layout\./);
  });

  it('refuses a pack the layout does not use', () => {
    const job = sampleExportJob();
    job.look.stylePacks = jobWithPack().look.stylePacks;
    expect(checkExportJob(job)).toBe(
      'look.stylePacks must be only packs the layout uses (example:combo.pop is not used)',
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

  it("refuses a layout with a pack style whose options are not the pack's", () => {
    const job = jobWithPack();
    const combo = job.look.layout.elements.find((element) => element.type === 'combo')!;
    combo.options = { ...combo.options, popMs: 5 };
    expect(checkExportJob(job)).toMatch(/^look\.layout\./);
  });
});
