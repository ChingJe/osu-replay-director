// Writes the sample project and layout preset of project format 2 into
// packages/core/test/fixtures/format-2 (see the README there): the project through the
// project store and the layout preset through the layout preset store of the main process, so that
// the files are the bytes the application writes. The data is made by packages/web/test/format-sample.ts
// out of made-up values only; making it twice gives the same files.
//
//   node scripts/make-format-sample.mjs [--out <folder>]
//
// The samples are a record of what version 0.3.0 writes: once that version is out they are never
// made again, so the script refuses to replace files that are there (`--out` another folder to
// look at what the current code writes now).
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFormatSample } from '../packages/web/test/format-sample.ts';
import { LayoutPresetStore } from '../packages/server/src/layout-presets/store.ts';
import { ProjectStore } from '../packages/server/src/projects/store.ts';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const at = argv.indexOf('--out');
const out = path.resolve(
  at < 0 ? path.join(repository, 'packages', 'core', 'test', 'fixtures', 'format-2') : argv[at + 1],
);

const targets = {
  project: path.join(out, 'project.json'),
  layout: path.join(out, 'layout-preset.json'),
};
for (const file of Object.values(targets)) {
  if (existsSync(file)) {
    console.error(`${file} is there already: the format 2 samples are never made again.`);
    process.exit(1);
  }
}

const sample = await buildFormatSample();
const scratch = await mkdtemp(path.join(os.tmpdir(), 'format-sample-'));
try {
  const warn = (message) => console.warn(message);
  await new ProjectStore(() => path.join(scratch, 'projects'), warn).save(
    sample.projectId,
    sample.meta,
    sample.project,
    true,
  );
  await new LayoutPresetStore(() => path.join(scratch, 'layouts'), warn).save(
    sample.layoutPresetId,
    sample.layoutPreset,
  );
  mkdirSync(out, { recursive: true });
  await copyFile(path.join(scratch, 'projects', `${sample.projectId}.json`), targets.project);
  await copyFile(path.join(scratch, 'layouts', `${sample.layoutPresetId}.json`), targets.layout);
  console.log(`Wrote ${targets.project} and ${targets.layout}`);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
