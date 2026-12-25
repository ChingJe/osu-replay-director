// Writes the sample projects and layout presets of a released version into its folder of
// packages/core/test/fixtures (see the README there): the projects through the project store and
// the layout presets through the layout preset store of the main process, so that the files are the
// bytes the application writes. The data is made out of made-up values only, by
// packages/web/test/format-sample.ts (0.3.0, the first of project format 2) or
// format-sample-v040.ts; making it twice gives the same files.
//
//   node scripts/make-format-sample.mjs [--version 0.3.0|0.4.0] [--out <folder>]
//
// The samples are a record of what that version writes: once it is out they are never made again,
// so the script refuses to replace files that are there (`--out` another folder to look at what the
// current code writes now).
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { LayoutPresetStore } from '../packages/server/src/layout-presets/store.ts';
import { ProjectStore } from '../packages/server/src/projects/store.ts';

// The pages' modules import fonts and pictures, which the bundler serves and Node cannot load.
registerHooks({
  load: (url, context, nextLoad) =>
    /\.(woff2?|ttf|otf|png|svg|css|ogg|wav)(\?.*)?$/.test(url)
      ? { format: 'module', source: 'export default "";', shortCircuit: true }
      : nextLoad(url, context),
});

// The bundler also gives the pages this constant.
globalThis.__ORD_TEST_HOOKS__ = false;

const VERSIONS = {
  '0.3.0': {
    folder: 'format-2',
    build: async () => {
      const { buildFormatSample } = await import('../packages/web/test/format-sample.ts');
      const sample = await buildFormatSample();
      return {
        projects: [
          {
            file: 'project.json',
            id: sample.projectId,
            meta: sample.meta,
            project: sample.project,
          },
        ],
        layoutPresets: [
          { file: 'layout-preset.json', id: sample.layoutPresetId, preset: sample.layoutPreset },
        ],
      };
    },
  },
  '0.4.0': {
    folder: 'v0.4.0',
    build: async () =>
      (await import('../packages/web/test/format-sample-v040.ts')).buildVersion040Samples(),
  },
};

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({
  options: { version: { type: 'string', default: '0.3.0' }, out: { type: 'string' } },
});
const version = VERSIONS[values.version];
if (version === undefined) {
  console.error(`There are samples of ${Object.keys(VERSIONS).join(' and ')} only.`);
  process.exit(1);
}
const out = path.resolve(
  values.out ?? path.join(repository, 'packages', 'core', 'test', 'fixtures', version.folder),
);

const samples = await version.build();
const all = [...samples.projects, ...samples.layoutPresets];
for (const { file } of all) {
  if (existsSync(path.join(out, file))) {
    console.error(`${path.join(out, file)} is there already: samples are never made again.`);
    process.exit(1);
  }
}

const scratch = await mkdtemp(path.join(os.tmpdir(), 'format-sample-'));
try {
  const warn = (message) => console.warn(message);
  const projects = new ProjectStore(() => path.join(scratch, 'projects'), warn);
  const layouts = new LayoutPresetStore(() => path.join(scratch, 'layouts'), warn);
  mkdirSync(out, { recursive: true });
  for (const { file, id, meta, project } of samples.projects) {
    await projects.save(id, meta, project, true);
    await copyFile(path.join(scratch, 'projects', `${id}.json`), path.join(out, file));
  }
  for (const { file, id, preset } of samples.layoutPresets) {
    await layouts.save(id, preset);
    await copyFile(path.join(scratch, 'layouts', `${id}.json`), path.join(out, file));
  }
  console.log(`Wrote ${all.map(({ file }) => path.join(out, file)).join(', ')}`);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
