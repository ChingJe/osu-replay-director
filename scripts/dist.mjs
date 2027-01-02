// Builds the release packages of this machine's platform into out/release:
//   Windows x64: osu-replay-director-win-x64.zip (the unpacked application)
//   Linux x64:   osu-replay-director-linux-x64.tar.gz
// and a SHA256SUMS-<platform>.txt beside them. Each archive holds one folder, whose name has the
// version too.
//
// Usage: node scripts/dist.mjs [--dir] [--skip-build]
//   --dir         only unpack the application into out/release/<platform>-unpacked (a quick check)
//   --skip-build  reuse the web, desktop and helper builds that are there
//   --allow-test-hooks  package builds made with ORD_TEST_HOOKS=1 (a package for testing only)
//
// Each platform is built on itself (the release workflow has a runner for each): the helper
// is a native build, and the Windows executable's icon is written by a Windows tool. The steps:
// build the renderer and the main process, build the helper for the platform, stage a minimal
// application folder (its package.json and the bundled main process, no node_modules: the
// bundle holds everything), and let electron-builder add Electron and the resources.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  PLATFORMS,
  artifactName,
  buildRequest,
  distConfig,
  distOptions,
  downloadName,
  hostPlatform,
  missingResources,
  repoLayout,
  stagedPackageJson,
} from './dist-config.mjs';
import { desktopDir, root, run, runNpm } from './lib.mjs';
import { testHookBuilds } from './test-hooks-marker.mjs';

const options = distOptions(process.argv.slice(2));

const platform = hostPlatform();
if (platform === null) {
  console.error(
    `Packages are built for Windows x64 and Linux x64 only (this is ${process.platform} ${process.arch}).`,
  );
  process.exit(1);
}
const info = PLATFORMS[platform];
const outDir = path.join(root, 'out', 'release');
const stageDir = path.join(root, 'out', 'stage');
const layout = repoLayout(root, info.helperRid);
// For tests of the checks below: the main process build to look at instead of the repository's.
if (process.env.ORD_DESKTOP_DIST) layout.desktopDist = path.resolve(process.env.ORD_DESKTOP_DIST);

const desktopPackage = JSON.parse(await readFile(path.join(desktopDir, 'package.json'), 'utf8'));
const electronVersion = desktopPackage.devDependencies.electron;

/** Fails with `what` unless `file` exists. */
async function require(file, what) {
  try {
    await stat(file);
  } catch {
    console.error(`Missing ${what}: ${file}`);
    process.exit(1);
  }
}

if (!options.skipBuild) {
  for (const args of [['run', 'build', '--workspaces', '--if-present']]) {
    const code = await runNpm(args, { cwd: root });
    if (code !== 0) process.exit(code);
  }
  const helperCode = await run(
    process.execPath,
    [path.join(root, 'scripts', 'build-helper.mjs'), '--rid', info.helperRid, '--require'],
    { cwd: root },
  );
  if (helperCode !== 0) process.exit(helperCode);
}

// A release package must not hold the test-only code (the audio capture and the test hook).
const withHooks = testHookBuilds([layout.webDist, layout.desktopDist]);
if (withHooks.length > 0 && !options.allowTestHooks) {
  console.error(
    `Refusing to package builds made with ORD_TEST_HOOKS=1: ${withHooks.join(', ')}\n` +
      'Build again without the variable (npm run build), or pass --allow-test-hooks for a package that is only for testing.',
  );
  process.exit(1);
}

await require(path.join(layout.webDist, 'index.html'), 'the built renderer (npm run build)');
await require(path.join(layout.webDist, 'export.html'), 'the built render page (npm run build)');
await require(path.join(
  layout.webDist,
  'style-preview.html',
), 'the built style preview page (npm run build)');
await require(path.join(layout.desktopDist, 'main.mjs'), 'the built main process');
await require(path.join(layout.desktopDist, 'preload.cjs'), 'the built preload script');
await require(path.join(layout.helper, info.helperExecutable), 'the helper build');
await require(path.join(
  layout.samples,
  'player',
  'player.json',
), 'the sample data of the practice (npm run build)');

/** The Electron files of the installed `electron` package, so the package holds the tested build. */
const electronExecutable = createRequire(path.join(desktopDir, 'package.json'))('electron');
const electronDist = path.dirname(electronExecutable);

const config = distConfig({
  root,
  platform,
  version: desktopPackage.version,
  stageDir,
  outDir,
  electronVersion,
  electronDist,
});
const missing = missingResources(config);
for (const { from, to } of missing) console.error(`Missing the package's ${to}: ${from}`);
if (missing.length > 0) process.exit(1);

// The staged application folder: what Electron starts. Source maps stay out of the package.
await rm(stageDir, { recursive: true, force: true });
await mkdir(stageDir, { recursive: true });
await writeFile(
  path.join(stageDir, 'package.json'),
  `${JSON.stringify(stagedPackageJson(desktopPackage), null, 2)}\n`,
);
await cp(layout.desktopDist, path.join(stageDir, 'dist'), {
  recursive: true,
  filter: (source) => !source.endsWith('.map'),
});
await rm(outDir, { recursive: true, force: true });

const builder = await import('electron-builder');
await builder.build(buildRequest({ platform, dir: options.dir, config }, builder));

if (options.dir) {
  console.log(`Unpacked into ${path.join(outDir, `${platform}-unpacked`)}`);
  process.exit(0);
}

// Renamed only now: electron-builder names the folder in a tar.gz after its file.
for (const ext of info.targets) {
  await rename(
    path.join(outDir, artifactName(platform, desktopPackage.version, ext)),
    path.join(outDir, downloadName(platform, ext)),
  );
}

// Sizes and checksums of what was built.
const artifacts = (await readdir(outDir, { withFileTypes: true }))
  .filter((entry) => entry.isFile() && /\.(zip|tar\.gz)$/.test(entry.name))
  .map((entry) => entry.name)
  .sort();
const sums = [];
for (const name of artifacts) {
  const file = path.join(outDir, name);
  const bytes = await readFile(file);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  sums.push(`${sha256}  ${name}`);
  console.log(`${name}: ${(bytes.length / 1024 ** 2).toFixed(1)} MB, sha256 ${sha256}`);
}
await writeFile(path.join(outDir, `SHA256SUMS-${platform}.txt`), `${sums.join('\n')}\n`);
