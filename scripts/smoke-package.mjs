// Starts a built package once and checks that it works: the files the app reads (every file of
// the repository's built-in skins too) are in place, the helper answers, the app opens its
// window, loads its library screen, answers the page's first IPC call and lists the built-in
// skins. Then it does what a user does: imports a made-up beatmap set, which the app rates with
// its helper, plays it with Auto, opens the studio and leaves it, and exports three seconds of
// video with the built-in encoder and with ffmpeg (when installed), checking each file's frames.
// The windows' consoles are watched: any error fails the run. Used on what `npm run dist` makes.
//
// Usage: node scripts/smoke-package.mjs <folder of the extracted package> [--shots <folder>]
//   --shots   saves a screenshot of the window there
//   --version also checks that the app reports this version
//
// The app gets its own library, cache, settings and video folders (ORD_DATA_DIR, ORD_CACHE_DIR,
// Chromium's `--user-data-dir`, which Electron takes for the settings, logs and single-instance
// lock alike, and an output folder saved in its settings); none of the user's own is touched, and
// the run proves it (its start-up lines in the log under that folder, a second start handing
// over). ffmpeg and ffprobe are taken from PATH (ORD_FFMPEG_PATH and ORD_FFPROBE_PATH name
// others); without ffmpeg the ffmpeg export is skipped and the run says so. No process of the
// package may be left running after the style commands or after the app is stopped.
//
// Environment: ORD_SMOKE_ARGS adds command-line switches for the app (space separated), for CI
// only: a hosted Linux runner may not allow the app's sandbox (`--no-sandbox`); on a computer,
// set the sandbox up as the README's Download section says. Audio is muted; on Linux the app
// gets a virtual display (xvfb-run is needed) so that no window opens on the desktop.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { clickTrackWav, syntheticOsuFile } from '../e2e/synthetic-map.ts';
import { makeZip } from '../test-support/archives.ts';
import { PLATFORMS, repoLayout } from './dist-config.mjs';
import { root } from './lib.mjs';
import { checkNothingLeft, endProcess, processesUnder } from './smoke-leftovers.mjs';

/** A 1x1 transparent PNG. */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg==',
  'base64',
);

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { shots: { type: 'string' }, version: { type: 'string' } },
});
const packageDir = positionals[0] === undefined ? null : path.resolve(positionals[0]);
if (packageDir === null) {
  console.error(
    'Usage: node scripts/smoke-package.mjs <folder of the extracted package> [--shots <folder>]',
  );
  process.exit(2);
}

// On Linux the window must not open on the user's desktop: run again inside a virtual display.
if (process.platform === 'linux' && process.env.ORD_SMOKE_IN_XVFB !== '1') {
  const env = { ...process.env, ORD_SMOKE_IN_XVFB: '1' };
  delete env.WAYLAND_DISPLAY;
  if (env.XDG_SESSION_TYPE === 'wayland') delete env.XDG_SESSION_TYPE;
  const again = spawnSync(
    'xvfb-run',
    [
      '--auto-servernum',
      '--server-args=-screen 0 1920x1080x24',
      process.execPath,
      fileURLToPath(import.meta.url),
      ...process.argv.slice(2),
    ],
    { stdio: 'inherit', env, windowsHide: true },
  );
  if (again.error) {
    console.error('xvfb-run is needed to run the smoke check on Linux (the "xvfb" package).');
    process.exit(1);
  }
  process.exit(again.status ?? 1);
}

const windows = process.platform === 'win32';
const exe = path.join(packageDir, windows ? 'osu-replay-director.exe' : 'osu-replay-director');
const resources = path.join(packageDir, 'resources');
const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};

// 1. The files the app reads.
const helperExe = path.join(resources, 'helper', windows ? 'ord-helper.exe' : 'ord-helper');
const expected = [
  [exe, 'the executable'],
  [path.join(resources, 'web', 'index.html'), 'the renderer (web/index.html)'],
  [path.join(resources, 'web', 'export.html'), 'the render page (web/export.html)'],
  [
    path.join(resources, 'web', 'style-preview.html'),
    'the style preview page (web/style-preview.html)',
  ],
  [path.join(resources, 'builtin-skins'), 'the built-in skins'],
  [helperExe, 'the helper'],
  [
    path.join(resources, 'icons', windows ? 'icon.ico' : path.join('png', 'icon-256.png')),
    'the window icon',
  ],
  [path.join(resources, 'LICENSE'), 'the licence'],
  [path.join(resources, 'THIRD_PARTY_NOTICES.md'), 'the third-party notices'],
  [path.join(resources, 'app.asar'), 'the application archive'],
];
for (const [file, what] of expected) check(existsSync(file), `has ${what}`);
check(!existsSync(path.join(resources, 'default_app.asar')), 'has no default application');

/** Relative to `folder`, spelled with `/`; none when the folder is not there. */
async function filesUnder(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)))
    .map((file) => file.split(path.sep).join('/'))
    .sort();
}
const { builtinSkins } = repoLayout(root, PLATFORMS[windows ? 'win' : 'linux'].helperRid);
const skinFiles = await filesUnder(builtinSkins);
const packagedSkins = new Set(await filesUnder(path.join(resources, 'builtin-skins')));
const missingSkinFiles = skinFiles.filter((file) => !packagedSkins.has(file));
check(
  skinFiles.length > 0 && missingSkinFiles.length === 0,
  `has every file of the repository's built-in skins (${skinFiles.length - missingSkinFiles.length} of ${skinFiles.length}${missingSkinFiles.length > 0 ? `; missing ${missingSkinFiles.slice(0, 3).join(', ')}` : ''})`,
);
// As in the app's own list, a folder without a skin.ini is not a skin.
const builtinSkinIds = skinFiles
  .filter((file) => /^[^/]+\/skin\.ini$/i.test(file))
  .map((file) => `builtin:${file.split('/')[0]}`)
  .sort();
if (failures.length > 0) process.exit(1);

// 2a. The Electron fuses of the executable are set as the packaging asks (see dist-config.mjs).
{
  // A CommonJS package: its names are on `default` when the loader does not hoist them.
  const fuses = await import('@electron/fuses');
  const { FuseV1Options, getCurrentFuseWire } = fuses.default ?? fuses;
  // The states of a fuse are the characters "0" (off) and "1" (on) in the executable.
  const FUSE_OFF = 48;
  const FUSE_ON = 49;
  const wire = await getCurrentFuseWire(exe);
  const expectedFuses = [
    ['RunAsNode', FuseV1Options.RunAsNode, false],
    [
      'EnableNodeOptionsEnvironmentVariable',
      FuseV1Options.EnableNodeOptionsEnvironmentVariable,
      false,
    ],
    ['EnableNodeCliInspectArguments', FuseV1Options.EnableNodeCliInspectArguments, false],
    ['EnableCookieEncryption', FuseV1Options.EnableCookieEncryption, true],
    ['OnlyLoadAppFromAsar', FuseV1Options.OnlyLoadAppFromAsar, true],
    [
      'EnableEmbeddedAsarIntegrityValidation',
      FuseV1Options.EnableEmbeddedAsarIntegrityValidation,
      windows,
    ],
    ['GrantFileProtocolExtraPrivileges', FuseV1Options.GrantFileProtocolExtraPrivileges, false],
  ];
  for (const [name, key, on] of expectedFuses) {
    check(wire[key] === (on ? FUSE_ON : FUSE_OFF), `fuse ${name} is ${on ? 'on' : 'off'}`);
  }
}

// 2. The helper answers its hello (one JSON line in, one out).
async function helperHello() {
  const child = spawn(helperExe, [], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  try {
    const line = new Promise((resolve, reject) => {
      let text = '';
      child.stdout.on('data', (chunk) => {
        text += chunk;
        const end = text.indexOf('\n');
        if (end >= 0) resolve(text.slice(0, end));
      });
      child.on('error', reject);
      child.on('exit', () => reject(new Error('the helper ended without answering')));
      setTimeout(() => reject(new Error('the helper did not answer in 30 s')), 30_000).unref();
    });
    child.stdin.write(
      `${JSON.stringify({ id: 1, method: 'helper.hello', params: { protocol: 1 } })}\n`,
    );
    const answer = JSON.parse(await line);
    return answer.result ?? null;
  } finally {
    child.kill();
  }
}
try {
  const hello = await helperHello();
  check(
    hello !== null && typeof hello.helperVersion === 'string',
    `the helper answers hello (${JSON.stringify(hello?.runtime)})`,
  );
} catch (error) {
  check(false, `the helper answers hello (${error.message})`);
}

// 3. The app: window, library screen, IPC.
const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
/** The switches every start of the app gets (ORD_SMOKE_ARGS). */
const extraArgs = process.env.ORD_SMOKE_ARGS?.split(' ').filter(Boolean) ?? [];
const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ord-smoke-'));
const port = await freePort();
const userData = path.join(tempDir, 'user-data');
const env = {
  ...process.env,
  ORD_DATA_DIR: path.join(tempDir, 'library'),
  ORD_CACHE_DIR: path.join(tempDir, 'cache'),
  ORD_MUTE_AUDIO: '1',
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.ORD_DEV_SERVER_URL;
await checkNothingLeft(packageDir, 'before the run', check);
// 2b. The commands on a folder of styles, as an author runs them from the package: make a folder
// of a look, check it, draw one style of it and pack it. They run beside nothing else here, but
// they must work with the package's own files (the preview page, the commands' bundle).
{
  const work = path.join(tempDir, 'styles');
  await mkdir(work, { recursive: true });
  const look = path.join(work, 'look');
  const pictures = path.join(work, 'pictures');
  const run = (...args) => {
    const result = spawnSync(exe, [...args, ...extraArgs], {
      env,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 240_000,
    });
    // A command that did not end by itself has no exit code: what stopped it says why.
    if (result.status === null) {
      console.log(
        `${args[0]} was stopped by ${result.signal ?? result.error}:\n${result.stderr.slice(-1000)}`,
      );
    }
    return result;
  };
  const made = run('--style-new', look, '--from', 'arc');
  check(made.status === 0, `--style-new writes a look folder (exit ${made.status})`);
  const checked = run('--style-check', look);
  check(
    checked.status === 0 && checked.stdout.includes('is sound'),
    `--style-check finds it sound (exit ${checked.status})`,
  );
  const wrong = run('--style-check', path.join(work, 'no-such-folder'));
  check(wrong.status === 2, `--style-check of a missing folder ends with 2 (exit ${wrong.status})`);
  const drawn = run('--style-preview', look, '--only', 'combo', '--out', pictures);
  check(drawn.status === 0, `--style-preview draws one style of it (exit ${drawn.status})`);
  for (const picture of ['whole.png', path.join('styles-combo', 'ordinary.png')]) {
    const size = await stat(path.join(pictures, picture)).then(
      (info) => info.size,
      () => 0,
    );
    check(size > 1000, `--style-preview wrote ${picture} (${size} bytes)`);
  }
  const packed = run('--style-pack', look);
  const packSize = await stat(`${look}.ordlayout`).then(
    (info) => info.size,
    () => 0,
  );
  check(
    packed.status === 0 && packSize > 1000,
    `--style-pack writes the file (exit ${packed.status})`,
  );
}

// A style command that started the application again (to clean up after itself, say) would leave
// a copy running on the user's own settings folder, and the app below would meet its lock.
await checkNothingLeft(packageDir, 'after the style commands', check);

const app = spawn(
  exe,
  [
    `--remote-debugging-port=${port}`,
    // A packaged app takes its settings folder only from Chromium's own switch, and muted audio
    // the same way; nothing here reaches the user's own folders or speakers.
    `--user-data-dir=${userData}`,
    '--mute-audio',
    ...extraArgs,
  ],
  {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    // The app's window is what the smoke test looks at: windowsHide would hide its first window.
    windowsHide: false,
  },
);
let appOutput = '';
for (const stream of [app.stdout, app.stderr])
  stream.on('data', (chunk) => (appOutput = (appOutput + chunk).slice(-4000)));
const exited = new Promise((resolve) => app.on('exit', (code) => resolve(code)));

/** Ends the app and what it started. */
async function stop() {
  if (app.exitCode !== null) return;
  if (windows)
    spawnSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
  else app.kill('SIGTERM');
  const gone = await Promise.race([
    exited,
    new Promise((r) => setTimeout(() => r('timeout'), 10_000)),
  ]);
  if (gone === 'timeout') {
    app.kill('SIGKILL');
    await Promise.race([exited, new Promise((r) => setTimeout(r, 5_000))]);
  }
}

// One deadline for the whole run, and the same clean-up for an interrupt: a call without a
// timeout of its own (a page call that never answers) cannot leave the app or the folder behind.
let abandoned = false;
async function abandon(reason) {
  if (abandoned) return;
  abandoned = true;
  console.error(`The smoke test stopped: ${reason}`);
  if (appOutput !== '') console.error(`--- the app's last output ---\n${appOutput}`);
  await stop();
  await checkNothingLeft(packageDir, 'after the run was stopped early', check);
  await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  process.exit(1);
}
const deadlineMs = Number(process.env.ORD_SMOKE_TIMEOUT_MS) || 15 * 60_000;
setTimeout(() => void abandon(`it ran longer than ${deadlineMs / 1000} s`), deadlineMs).unref();
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void abandon(`${signal}`));

// What the windows' consoles and workers did, over the whole run.
const consoleErrors = [];
const workersStarted = [];
const workerName = (url) => (url.split('/').pop() ?? url).replace(/[?#].*$/, '');

/** Collects the console errors and the workers of every window the app opens. */
function watchWindows(browser) {
  const watchPage = (candidate) => {
    const where = () => candidate.url().replace(/^ord:\/\/app\//, '') || '(window)';
    candidate.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(`${where()}: ${message.text()}`);
    });
    candidate.on('pageerror', (error) => consoleErrors.push(`${where()}: ${error.message}`));
    const watchWorker = (worker) => {
      workersStarted.push(worker.url());
    };
    for (const worker of candidate.workers()) watchWorker(worker);
    candidate.on('worker', watchWorker);
  };
  for (const context of browser.contexts()) {
    for (const candidate of context.pages()) watchPage(candidate);
    context.on('page', watchPage);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `read` until it answers something other than null/false, or throws after `timeout`. */
async function until(what, read, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`${what} did not happen in ${timeout / 1000} s`);
    await sleep(250);
  }
}

/** The path of the first `name` on PATH (or the one `variable` names), or null. */
function findProgram(variable, name) {
  const probeProgram = (file) =>
    spawnSync(file, ['-version'], { stdio: 'ignore', timeout: 10_000, windowsHide: true })
      .status === 0;
  const chosen = process.env[variable];
  if (chosen) return probeProgram(chosen) ? chosen : null;
  return probeProgram(name) ? name : null;
}

/** The decoded video frames and the audio stream of `file`, read with ffprobe. */
function probeVideo(ffprobe, file) {
  const result = spawnSync(
    ffprobe,
    ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffprobe failed: ${result.stderr}`);
  const parsed = JSON.parse(result.stdout);
  const video = parsed.streams.find((stream) => stream.codec_type === 'video');
  const audio = parsed.streams.find((stream) => stream.codec_type === 'audio');
  return {
    frames: Number(video?.nb_read_frames),
    size: video === undefined ? null : `${video.width}x${video.height}`,
    audio: audio?.codec_name ?? null,
    seconds: Number(parsed.format.duration),
  };
}

/** The part of the video the smoke test exports, in ms of video time (on the frame grid). */
const MARK_IN = 11_000;
const MARK_OUT = 14_000;
const FPS = 30;
const DIFFICULTY = 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu';

/**
 * What a user does with the package, on a made-up beatmap set: import, play with Auto, open the
 * studio and leave it, then export a part of the video with each encoder.
 */
async function userFlow(page, session) {
  const shot = async (name) => {
    if (values.shots === undefined) return;
    await mkdir(values.shots, { recursive: true });
    await page.screenshot({
      path: path.join(values.shots, `smoke-${process.platform}-${name}.png`),
    });
  };
  const invoke = (channel, request) =>
    page.evaluate(([name, body]) => window.ord.invoke(name, body), [channel, request]);

  // The user's export settings: where the videos go (a folder of this run).
  const videos = path.join(tempDir, 'videos');
  await mkdir(videos, { recursive: true });
  // The folder is a setting of this computer; the page reads it again after a reload.
  const saved = await invoke('settings.writeMachine', {
    settings: { export: { output: { folder: videos } } },
  });
  check(
    saved.ok === true,
    `the export folder is set (${saved.ok ? videos : saved.error?.message})`,
  );
  await page.reload();
  await page.waitForSelector('#beatmap-sets[data-state="ready"]', { timeout: 60_000 });

  // Import a made-up beatmap set as a drop on the page does.
  const archive = path.join(tempDir, 'Synthetic Artist - Synthetic Song.osz');
  await writeFile(
    archive,
    makeZip([
      { name: DIFFICULTY, data: syntheticOsuFile('click.wav') },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await page.evaluate(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'smoke-set';
    input.hidden = true;
    document.body.append(input);
  });
  const { root } = await session.send('DOM.getDocument');
  const { nodeId } = await session.send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: '#smoke-set',
  });
  await session.send('DOM.setFileInputFiles', { files: [archive], nodeId });
  const imported = await page.evaluate(async () => {
    const input = document.getElementById('smoke-set');
    const dropped = await window.ord.dropFiles([...input.files]);
    if (!dropped.ok) return dropped;
    const tokens = dropped.value.flatMap((entry) => (entry.ok ? [entry.token] : []));
    return window.ord.invoke('library.import', { tokens });
  });
  check(
    imported.ok === true && imported.value.every((result) => result.ok),
    `a beatmap set is imported (${imported.ok ? imported.value.length : imported.error?.message})`,
  );
  // The packaged app also lists the beatmaps of any osu! installation on this computer (read
  // only), so the new set is looked for by its difficulty, not by the library's size.
  const listed = await until('the imported set to be listed', async () => {
    const sets = await invoke('library.listBeatmapSets', {});
    for (const set of sets.value ?? []) {
      const found = set.difficulties.find((d) => d.filename === DIFFICULTY);
      if (found !== undefined) return { setId: set.id, md5: found.md5 };
    }
    return null;
  });
  check(listed !== null, 'the library lists the imported set');
  // The helper answering by itself does not show that the app found it and can compute with it.
  const stars = await invoke('pp.difficulty', { beatmap: listed, mods: [] });
  check(
    stars.ok === true && stars.value.starRating > 0,
    `the app computes the star rating with its helper (${stars.ok ? stars.value.starRating.toFixed(2) : stars.error?.code})`,
  );

  // Play it with Auto.
  await page.setViewportSize({ width: 1600, height: 900 });
  // Searched for in the list, then picked; its difficulty is in the detail panel.
  await page.fill('#library-search', 'Synthetic Song');
  await page.click(`#beatmap-sets [data-set-id="${imported.value[0].id}"]`, { timeout: 60_000 });
  await page.click(`[data-difficulty="${DIFFICULTY}"]`, { timeout: 60_000 });
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  check(true, 'Auto plays the beatmap (the player is ready)');
  await sleep(1500);
  await shot('play');

  // The studio, and back.
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]', { timeout: 30_000 });
  await page.waitForSelector('.playback-stage .preview-canvas', {
    state: 'attached',
    timeout: 30_000,
  });
  check(true, 'the studio opens (its preview is drawn)');
  await sleep(1500);
  await shot('studio');
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback:not([data-studio])', { timeout: 30_000 });
  check(true, 'the studio closes again');
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]', { timeout: 30_000 });
  await page.waitForSelector('.playback-stage .preview-canvas', { state: 'attached' });

  // The part to export: In and Out marks on the timeline's ruler.
  const mark = async (ms, key) => {
    const lane = page.locator('[data-lane="ruler"]');
    await lane.waitFor({ state: 'visible' });
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const box = await lane.boundingBox();
    const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
    await page.mouse.click(box.x + ms * px, box.y + box.height / 2);
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press(key);
  };
  await mark(MARK_IN, 'KeyI');
  await mark(MARK_OUT, 'KeyO');

  const ffmpegStatus = await invoke('ffmpeg.status', {});
  const ffmpegFound = ffmpegStatus.ok === true && ffmpegStatus.value.found;
  const ffprobe = findProgram('ORD_FFPROBE_PATH', 'ffprobe');
  // As in the tests (`ORD_REQUIRE_FFMPEG=1`), a missing ffmpeg or ffprobe is a failure, not a skip.
  if (process.env.ORD_REQUIRE_FFMPEG === '1') {
    check(ffmpegFound, 'the app finds ffmpeg (ORD_REQUIRE_FFMPEG=1)');
    check(ffprobe !== null, 'ffprobe is found (ORD_REQUIRE_FFMPEG=1)');
  }
  if (ffprobe === null)
    console.log('note: ffprobe was not found; the frame counts are not checked');
  const frames = ((MARK_OUT - MARK_IN) * FPS) / 1000;

  const encoders = [['webcodecs', 'built-in encoder']];
  if (ffmpegFound) encoders.push(['ffmpeg', 'ffmpeg']);
  else console.log('SKIPPED: the ffmpeg export (no ffmpeg was found by the app)');
  for (const [kind, label] of encoders) {
    const name = `smoke ${kind}`;
    await page.keyboard.press('Control+KeyE');
    await page.waitForSelector('dialog[data-dialog="export"][open]');
    await page.fill('[data-export-name]', name);
    await page.click('[data-segmented="export-range"] [data-value="marks"]');
    await page.click(`[data-segmented="export-encoder"] [data-value="${kind}"]`);
    await page.click('[data-select="export-resolution"] .select__btn');
    await page.click('[data-select="export-resolution"] [role="option"][data-value="1280x720"]');
    await page.click('[data-select="export-fps"] .select__btn');
    await page.click(`[data-select="export-fps"] [role="option"][data-value="${FPS}"]`);
    const blur = page.locator('[data-switch="export-motion-blur"]');
    if ((await blur.getAttribute('aria-checked')) === 'true') await blur.click();
    // Never write outside this run's folder: stop before the export when the dialog says another.
    const folder = await page.textContent('[data-export-folder]');
    if (folder !== videos) throw new Error(`the dialog's folder is ${JSON.stringify(folder)}`);
    const summary = await page.textContent('[data-export-summary]');
    check(
      summary.includes(`${frames} frames`),
      `the ${label}'s dialog counts ${frames} frames (${JSON.stringify(summary)})`,
    );
    if (kind === 'webcodecs') await shot('export-dialog');
    await page.click('#export-start');
    await page.waitForSelector('dialog[data-dialog="export"]', { state: 'detached' });
    const item = await until(
      `the ${label} export to end`,
      async () => {
        const queue = await invoke('export.queue', {});
        const found = queue.value?.items.find((candidate) => candidate.fileName.startsWith(name));
        return found !== undefined && ['done', 'failed', 'cancelled'].includes(found.state)
          ? found
          : null;
      },
      300_000,
    );
    check(
      item.state === 'done',
      `the ${label} export is done (${item.state}${item.error ? `: ${JSON.stringify(item.error)}` : ''})`,
    );
    const file = path.join(videos, item.fileName);
    const written = await stat(file).catch(() => null);
    check(written !== null && written.size > 0, `the ${label} file exists (${item.fileName})`);
    if (written !== null && ffprobe !== null) {
      const probed = probeVideo(ffprobe, file);
      check(
        probed.frames === frames && probed.size === '1280x720' && probed.audio !== null,
        `the ${label} file has ${frames} frames of 1280x720 and sound (${JSON.stringify(probed)})`,
      );
    }
    if (kind === 'webcodecs') await shot('export-done');
  }
}

/** The lines of the log the app keeps in the folder it was given. */
async function appLogLines() {
  const text = await readFile(path.join(userData, 'logs', 'ord.log'), 'utf8').catch(() => '');
  return text.split('\n').filter((line) => line !== '');
}

/**
 * The app's own log of its start must be under the folder this run gave it (so its settings, logs
 * and single-instance lock are all there, not in the user's own); then the same program started
 * again on that folder must end by itself and leave a line in that log saying it handed over.
 * False when the start-up lines are not there: the run must not go on.
 */
async function checkIsolatedAndHandedOver() {
  // A control for the leftover check: it must see the app that is running now, or "nothing is
  // left" would mean nothing (a path form that does not match the system's).
  check(
    processesUnder(packageDir).some((entry) => entry.pid === app.pid),
    'the leftover check sees the running app',
  );
  const startLines = await until(
    'the start-up lines in the log under the given folder',
    async () => {
      const lines = await appLogLines();
      const wanted = ['single-instance lock taken', 'window created and shown'];
      return wanted.every((step) =>
        lines.some((line) => /Startup \+\d+ ms: /.test(line) && line.includes(step)),
      )
        ? lines
        : null;
    },
  ).catch(() => []);
  check(
    startLines.length > 0,
    `the app's start-up lines are in the log under the folder it was given (${path.join(userData, 'logs', 'ord.log')})`,
  );
  if (startLines.length === 0) return false;

  const second = spawn(exe, [`--user-data-dir=${userData}`, '--mute-audio', ...extraArgs], {
    env,
    stdio: 'ignore',
    // Its window would be the first one's: it ends at once and shows none of its own.
    windowsHide: true,
  });
  const code = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      endProcess(second.pid, true);
      resolve('timeout');
    }, 60_000);
    second.once('exit', (exitCode) => {
      clearTimeout(timer);
      resolve(exitCode);
    });
  });
  check(code === 0, `a second start on the same folder ends by itself (${code})`);
  const lines = await until('the lines of the second start', async () => {
    const now = await appLogLines();
    return now.some((line) => line.includes('Second instance started')) &&
      now.some((line) => line.includes('held by another instance'))
      ? now
      : null;
  }).catch(() => []);
  check(
    lines.length > 0,
    'the log under the given folder says the second start ended and the first one answered it',
  );
  return true;
}

try {
  const { chromium } = await import('playwright');
  let browser = null;
  for (let attempt = 0; attempt < 60 && browser === null; attempt++) {
    if (app.exitCode !== null) break;
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 2000 });
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  check(browser !== null, 'the app starts and its window can be reached');
  if (browser !== null) {
    watchWindows(browser);
    const page = await (async () => {
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        const found = browser
          .contexts()
          .flatMap((context) => context.pages())
          .find((candidate) => candidate.url().startsWith('ord://app/'));
        if (found !== undefined) return found;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return null;
    })();
    check(page !== null, 'the window shows the app page (ord://app/)');
    if (page !== null) {
      try {
        await page.waitForSelector('#beatmap-sets[data-state="ready"]', { timeout: 60_000 });
        check(true, 'the library screen loads');
      } catch {
        check(false, 'the library screen loads');
      }
      try {
        if (!(await checkIsolatedAndHandedOver())) {
          await abandon("the app's start-up lines are not in the folder it was given");
        }
      } catch (error) {
        check(false, `the app's own folder and a second start are checked (${error.message})`);
      }
      const info = await page.evaluate(() => window.ord.invoke('app.info', {})).catch(() => null);
      check(
        info?.ok === true &&
          (values.version === undefined || info.value.version === values.version),
        `the page's first IPC call answers (version ${info?.value?.version})`,
      );
      const skins = await page
        .evaluate(() => window.ord.invoke('library.listSkins', {}))
        .catch(() => null);
      const listedBuiltin = (skins?.ok === true ? skins.value : [])
        .filter((skin) => skin.builtin)
        .map((skin) => skin.id)
        .sort();
      check(
        listedBuiltin.join() === builtinSkinIds.join(),
        `the app lists the built-in skins (${listedBuiltin.join(', ') || 'none'})`,
      );
      // A dropped picture is inspected in a worker thread started from inside the app archive.
      const picture = path.join(tempDir, 'smoke.png');
      await writeFile(picture, TINY_PNG);
      await page.evaluate(() => {
        const input = document.createElement('input');
        input.type = 'file';
        input.id = 'smoke-dropped';
        input.hidden = true;
        document.body.append(input);
      });
      // Over a remote connection Playwright would send the file's bytes, which have no path on
      // this computer; the debugger protocol sets the file itself, as a drop does.
      const session = await page.context().newCDPSession(page);
      const { root } = await session.send('DOM.getDocument');
      const { nodeId } = await session.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: '#smoke-dropped',
      });
      await session.send('DOM.setFileInputFiles', { files: [picture], nodeId });
      const inspected = await page
        .evaluate(async () => {
          const input = document.getElementById('smoke-dropped');
          return window.ord.dropMediaFiles([...input.files], {
            linkMode: 'all',
            sounds: 'each',
            quality: 'balanced',
          });
        })
        .catch((error) => ({ ok: false, error }));
      check(
        inspected.ok === true && inspected.value.length === 1,
        `the media worker inspects a dropped picture (${JSON.stringify(inspected.ok ? inspected.value[0] : inspected.error)?.slice(0, 80)})`,
      );
      const title = await page.title();
      check(title !== '', `the window has a title (${JSON.stringify(title)})`);
      if (values.shots !== undefined) {
        await mkdir(values.shots, { recursive: true });
        const file = path.join(values.shots, `smoke-${process.platform}.png`);
        await page.screenshot({ path: file });
        console.log(`screenshot: ${file}`);
      }
      try {
        await userFlow(page, session);
      } catch (error) {
        check(false, `the user flow runs (${error.message})`);
      }
      const workerKinds = [...new Set(workersStarted.map(workerName))].sort();
      console.log(`workers started: ${workerKinds.join(', ') || 'none'}`);
      for (const wanted of ['auto-worker', 'wave-worker', 'mix-worker', 'frame-sender-worker']) {
        check(
          workerKinds.some((kind) => kind.startsWith(wanted)),
          `the ${wanted} started`,
        );
      }
      check(
        consoleErrors.length === 0,
        `no console errors in any window (${consoleErrors.length})`,
      );
      for (const line of consoleErrors.slice(0, 10)) console.error(`  console error: ${line}`);
    }
    await browser.close().catch(() => {});
  }
  // Still running after all that: the app did not crash on its way.
  check(app.exitCode === null, 'the app is still running');
  // Its settings and logs went to the folder it was given, not to the user's own.
  const kept = await readdir(userData).catch(() => []);
  check(
    kept.length > 0,
    `the app keeps its files in the folder it was given (${kept.length} entries)`,
  );
} finally {
  await stop();
  await checkNothingLeft(packageDir, 'after the app is stopped', check);
  const left = await readdir(tempDir).catch(() => []);
  await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  console.log(`temporary folder removed (${left.length} entries)`);
}
if (failures.length > 0) {
  if (appOutput !== '') console.error(`--- the app's last output ---\n${appOutput}`);
  console.error(`${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log('The package works.');
