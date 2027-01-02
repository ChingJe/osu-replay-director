# Development

How to build, test and change osu-replay-director. Read [CONTRIBUTING.md](../CONTRIBUTING.md) before you open a pull request.

## Requirements

[Node.js](https://nodejs.org/) 24 or later (with npm). Windows and
Linux are supported; macOS is not. Reading osu!lazer's database and computing
star ratings and pp also need the .NET helper (`helpers/ord-helper`, which
runs osu!'s own difficulty and performance calculators), built with the
[.NET SDK](https://dotnet.microsoft.com/download) 10 or later. The SDK is
optional: without it the helper's build and tests are skipped with a warning,
and the rest of the application works as before.

## Scripts

```sh
npm ci              # install dependencies (Electron is downloaded on first launch)
npm run dev         # run the app with hot reload (Vite dev server + Electron)
npm start           # build and run the production version (`-- --devtools` adds F12)
npm test            # all Vitest tests, the real-data suites included
npm run test:unit   # the same without the slow real-data suites (*-real.test.ts, *-real-data.test.ts)
npm run test:helper # build the .NET helper and run its tests (needs the .NET SDK)
npm run test:e2e    # build, then drive the app with Playwright
npm run typecheck   # type-check all packages
npm run build       # build the renderer, the main process, the pictures of built-in styles, the helper
npm run site:dev    # the user manual site, with hot reload
npm run site:build  # build the manual site (fails on broken links)
npm run site:shots  # take the manual's pictures (not versioned); needs the site maps folder (below)
npm run site:publish # build the site; `-- --push` force-pushes it to gh-pages (dry run without; refuses while pictures are missing)
npm run lint        # formatting, lint rules, layering, unused code, file sizes, comments
npm run format      # rewrite files in the project's formatting
npm run audit:deps  # fail on known high or critical vulnerabilities in the dependencies (needs the npm registry; not part of check)
npm run check       # typecheck, lint, site build, helper tests, all Vitest tests
npm run check:quick # typecheck, lint and the unit tests without real data and the slowest files
npm run test:real-data # only the test files that read the local data folder
```

### First steps on a fresh checkout

1. `npm ci`.
2. `npm run test:helper`, before `npm test`. It builds the .NET helper and saves the small
   synthetic lazer databases that the helper tests read. Without the .NET SDK it is skipped with a
   warning, and so are the suites that need the helper (see below).
3. `npm test` (or `npm run check`, which does all of it).

### Which tests run when

`npm run check` must pass before a pull request. While working on a change, `npm run check:quick`
answers sooner: it leaves out the `*-real.test.ts` and `*-real-data.test.ts` files, the slowest
files, the site build and the helper tests (the suites that need the helper run when it is built).
`npm run test:real-data` runs every test file that reads the local data folder, found by what the
file and its test helpers import, not by its name.

The files these commands treat apart are listed in `scripts/test-sets.mjs`:

- the short tests that read the source tree as text (environment variable names, notices,
  generated pages, stylesheets), which `check` runs right after the lint;
- the slow files, which start first when Vitest has no record of an earlier run (a fresh checkout,
  CI) and are spread over the shards of `--shard`.

In CI the check of each system is split: one job runs `npm run check:static` (everything but the
rest of the unit tests) and three jobs each run a third of those tests. The jobs
`check (ubuntu-latest)` and `check (windows-latest)` pass only when all the parts of theirs did. To
run a failed part again, use "Re-run failed jobs" on the workflow run. The Linux tests install
ffmpeg and set `ORD_REQUIRE_FFMPEG=1`, so the tests that run ffmpeg fail there instead of skipping;
the Windows ones have no ffmpeg and skip them.

Suites that skip are not failures. A real-data suite skips when the files it reads are not on
your computer (see [Tests that need real data](#tests-that-need-real-data)), and a suite that
needs the helper skips when it is not built. Skips are normal for a contributor without a private
collection of beatmaps and replays; the `ORD_REQUIRE_*` variables turn them into failures.

Electron is downloaded the first time it is needed: by `npm run dev`, `npm start` or the first
`npm run test:e2e` (`npm ci` alone does not fetch it), so those need a network connection once.

On Linux, some distributions (recent Ubuntu, for example) do not let ordinary programs create user
namespaces, and Electron then stops at start with a message about `chrome-sandbox`. That applies
to the Electron that `npm run dev` runs as well as to a downloaded release: either set up
`node_modules/electron/dist/chrome-sandbox` as the README describes for a release, or pass
`--no-sandbox` for development only (`npm run dev -- --no-sandbox`).

### Type checking

`npm run typecheck` runs `tsc` once per package configuration:

| Configuration                                | Checks                                                                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `tsconfig.json` (root)                       | `test-support`, `scripts/test`, `e2e` and the root configuration files: the one owner of `test-support`                         |
| `packages/*/tsconfig.json`                   | The `src` and `test` of `server`, `desktop` and `builtin-skin`; `web`'s without its `*-real.test.ts` files; `core`'s `src` only |
| `packages/core/tsconfig.test.json`           | `core`'s tests, which need Node types that its `src` must not use                                                               |
| `packages/web/tsconfig.vite-config.json`     | `vite.config.ts`, which runs in Node                                                                                            |
| `packages/web/tsconfig.real-data-tests.json` | The `*-real.test.ts` files of `web`, which read local files with Node (excluded from `tsconfig.json`)                           |

A helper of `test-support` that a package's test imports is checked there as well, under that
package's options, but the root configuration is the one that lists the folder.

### Replay verification

`node scripts/verify-replays.mjs <replay folder> --songs <Songs folder>`
measures how well the engine reproduces real replays: it plays every `.osr`
of the folder on its beatmap (found by MD5 in an osu! stable `Songs` folder)
and compares the judgement counts, max combo and score with each replay's
header. Run it with `--help` for the options.

### Storyboard decoding time

`node --expose-gc scripts/bench-storyboard.mjs` times the storyboard decoder
on a made-up storyboard of 700,000 lines (`--lines`, `--runs` and `--seed`
change it) and reports for each run the wall time, the time spent collecting
garbage and about how much memory was allocated, then the median. The first
run of a process, as cold as when a project opens, is reported on its own too.
The storyboard is the one `packages/core/test/storyboard-synthetic.ts` makes for
the decoder's tests.

### Media samples

`node scripts/make-media-samples.mjs` makes small synthetic media files with
your ffmpeg (a recording in Matroska, a fragmented MP4, an HDR movie with a
turn tag, ProRes, WebM, sound files, ...) in `media-samples` of the local data
folder, with ffprobe's answer for each in a `manifest.json`; the tests of the
media readers compare what they find with it. `--long` also makes a two-hour
recording and other large files.

### Frame comparison against the base commit

Run `git fetch origin` first, so the base is current. A change to drawing or export can prove that the frames it should not touch stay
the same with `node scripts/frame-compare.mjs`, run like the e2e tests
(`ORD_E2E_GPU=1 ORD_E2E_XVFB=1 ORD_MUTE_AUDIO=1`, inside `xvfb-run -a` on Linux,
with the local data variables set). It makes a temporary worktree of the merge
base with `origin/main` (`--base <ref>` changes it), runs `npm ci` there,
records the frame hashes of the cases in `cases.json` (the `frame-baselines`
folder of the local data folder, or `--cases-dir`; `--cases a,b` limits them),
compares this checkout against those hashes in the same run, and removes the
worktree. The test code that draws the cases (`e2e/` and `test-support/`) is this checkout's in both runs: it is copied over those folders of the base worktree before the base is recorded, so that a case or a check the change adds can be recorded on the base (`--harness base` leaves the base's own). Nothing in the cases folder is changed; the compare step builds `dist` and writes `test-results` in this checkout, as any e2e run does. The helper build is taken from this checkout for both runs. `--work-dir <folder>` makes the script's own temporary folder inside `<folder>` (never inside the checkout) and removes only that; keep it short on Windows, where `npm ci` can hit the path length limit. The `ORD_FRAME_*` variables
(`ORD_FRAME_ALLOW`, `ORD_FRAME_SHORTER`, ...) pass through to the compare step;
`--keep` keeps the work folder and the base worktree (the script prints the command that removes it).

Besides the frames of the exported video, a case can ask for more: `skins` imports skin files of the local data folder (the
first replaces the skin a stored project file names, the second goes to the part of the play after the cut: its playfield,
skin elements and game sound), and `screen` pauses the studio's play screen (the playback view, which draws the play
through its own renderers and not through the compositor of the export) at fixed moments and hashes its picture:
`cutAtMs` and `secondSkin` cut the play in two skins and `at` lists the moments (ms into the play). The pictures are kept in
`test-results/e2e/default-frames`. A stored project file that the app cannot use is rebuilt from the defaults; a case that
opens one fails when that happens or when its clips are not the file's. The skin of the failure effect on the play screen is
not covered: the effect runs on the real clock and its end hides the play.

## Versions and releases

What the version numbers mean and how a release is made: [releasing.md](releasing.md).

## Code checks

`npm run lint` runs these checks; each also has its own script:

| Script                  | Tool                                   | Checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint:format`   | [Prettier](https://prettier.io/)       | Formatting (`npm run format` fixes it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `npm run lint:code`     | [Biome](https://biomejs.dev/) (linter) | Likely bugs and import cycles between modules (`biome.jsonc`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm run lint:unused`   | [knip](https://knip.dev/)              | Unused files, exports and dependencies (`knip.config.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `npm run lint:size`     | `scripts/check-file-size.mjs`          | Files over 800 lines in source (`packages/*/src`, `helpers/*/src`, `helpers/*/tools`, `scripts`) or 1,500 in tests (`packages/*/test`, `scripts/test`, `helpers/*/tests`, `e2e`, `test-support`); exceptions in `file-size.config.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `npm run lint:layers`   | `scripts/check-folder-layers.mjs`      | Every folder of `packages/core/src`, `web/src`, `server/src` and `desktop/src` (and in core every module at the top of `src`) is in a tier (`folder-tiers.json`); no file imports a higher tier, nor a package, module or Node.js module that `packages/import-bans.json` bans for its package                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `npm run lint:waits`    | `scripts/check-test-waits.mjs`         | A test (unit or `e2e/`) that imports or calls `sleep` or `waitForTimeout`, or builds a promise around `setTimeout` (see below); `e2e/` or `test-support` reading `Date.now()` (time a span with `performance.now()`, which a correction of the system clock cannot move)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `npm run lint:spawns`   | `scripts/check-child-processes.mjs`    | A program started through `node:child_process` (in the app, the tests or the scripts) without `windowsHide` in the call: on Windows a console program started by a process without a console (the app) would flash a console window                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `npm run lint:comments` | `scripts/check-comments.mjs`           | A comment that excuses a shortcut ("workaround", "hack", "for now" and the like; one that links its external source with an `https://` address is allowed), a module header over 2 lines and any other comment over 3 lines (6 when it links its external source with an `https://` address), in source and scripts (TypeScript and JavaScript read with oxc, and the C# of `helpers/`; tests are read for the words only). Comments with no empty line between them count as one. A line with words counts once for every 100 characters; delimiters, empty lines, C# doc tags alone on a line, JSDoc lines that only give a type and tool directives with a reason of up to 60 characters do not count, nor do the lines of a licence notice that name its copyright and licence. Files that already break a rule are listed in `comment-check.config.json` and a count may only fall |

`npm run audit:deps` (not part of `npm run check` or `npm run lint`) asks the
npm registry for known high or critical vulnerabilities in the dependencies
(`scripts/audit.mjs`); without a connection it warns and passes, unless
`ORD_REQUIRE_AUDIT=1` is set. It is left out of the check because a
vulnerability published upstream would make every job of every pull request
fail for reasons that have nothing to do with it. On GitHub it is the job
`audit` of its own workflow (`.github/workflows/audit.yml`), with
`ORD_REQUIRE_AUDIT=1`: it runs on every pull request and every push to `main`, once a week,
and at the start of every release build, so that a vulnerability published
upstream shows before a release is cut and not in the middle of it. A pull
request that updates the vulnerable dependency passes it. An advisory that
cannot be fixed yet is skipped for a while with an entry in
`scripts/audit-exceptions.json` (with a reason and an end date). Dependabot
proposes the updates.

### Waiting in unit tests

A fixed sleep in a test is a guess that a slow machine can prove wrong, so unit tests (`packages/*/test`,
`scripts/test` and `test-support`) do not use one; `npm run lint:waits` fails when they do. `test-support/timing.ts`
has the waits to use instead:

- `until(() => condition, { what })` (it answers nothing; `untilValue` of `e2e/timing.ts` is its end-to-end counterpart, which answers the value it waited for) waits for the thing itself (a request recorded, a state
  reached) and names what it waited for if it never happens. When nothing can be observed, give
  the fake a seam (a counter, a callback) rather than a longer sleep.
- `nextTurn()` lets the event loop turn once, for code whose asynchronous steps are all
  microtasks. `untilTurns` does the same until a condition holds, for tests with faked timers.
- `quietFor(ms)` is for a time in which nothing may happen (a request that must not go out); the
  test checks afterwards that it did not.

End-to-end tests (`e2e/`) follow the same rule. They wait with Playwright's own waiting
(`expect.poll`, `page.waitForFunction`, `locator.waitFor`), with `untilValue(read, check)` from
`e2e/timing.ts` (the e2e counterpart of `until`: it reads a value until `check` accepts it and
answers it) for what is not on the page, or with `waitForStableLayout` before a screenshot. Real
time passes only where the time is the point of the test, through the named helpers of
`e2e/timing.ts`: `quietFor` (nothing may happen),
`playFor` (media plays in real time), `letTimePass` (a clock is compared with the wall clock),
`spacedBy` (the spacing of inputs matters) and `sampleEvery` (the cadence of a sampler).

### Packaging on GitHub

`.github/workflows/package.yml` builds both packages (`npm run dist`: a `.zip` for Windows x64 and a
`.tar.gz` for Linux x64) on a Windows and a Linux runner and starts each once with
`scripts/smoke-package.mjs`. The release workflow calls it for every release; so does
`.github/workflows/package-main.yml` after every push to `main` (and never on a pull request), with no
release and nothing uploaded, so that a change that breaks packaging or the packaged app shows when it
is merged. A newer push to `main` cancels a run of that workflow that is still going. To try the same
locally: `npm run dist`, extract the archive, then `node scripts/smoke-package.mjs <folder>`
(`--shots <folder>` saves screenshots of the window there; `--version <version>` also checks that
the app reports that version).

The smoke test checks that the files the app reads (every file of the repository's built-in skins
and every picture built for the built-in styles too) are in place, that the helper answers, and that
the app opens its window, loads its library screen, answers the page's first IPC call and lists the
built-in skins. Then it does what a user does: it imports a made-up beatmap set, which the app rates
with its helper, plays it with Auto, opens the studio and leaves it, and exports three seconds of
video with the built-in encoder and with ffmpeg (when installed), checking each file's frames; last,
it gives the thumbnail a country and looks for the flag on it. The windows' consoles are watched:
any error fails the run. The app gets its own library, cache, settings and video folders
(`ORD_DATA_DIR`, `ORD_CACHE_DIR`, Chromium's `--user-data-dir`, which Electron takes for the
settings, logs and single-instance lock alike, and an output folder saved in its settings); none of
the user's own is touched, and the run proves it (its start-up lines in the log under that folder, a
second start handing over). ffmpeg and ffprobe are taken from `PATH` (`ORD_FFMPEG_PATH` and
`ORD_FFPROBE_PATH` name others); without ffmpeg the ffmpeg export is skipped and the run says so. No
process of the package may be left running after the style commands or after the app is stopped.
`ORD_SMOKE_ARGS` adds command-line switches for the app, for CI only: a hosted Linux runner may not
allow the app's sandbox (`--no-sandbox`); on a computer, set the sandbox up as the README's Download
section says. Audio is muted; on Linux the app gets a virtual display (`xvfb-run` is needed) so that
no window opens on the desktop.

### Repeated tests

Two more checks run only on GitHub, because they repeat tests for a long time:

- Every pull request runs the unit-test files it adds or changes up to 20 times on Linux and
  Windows (the jobs `repeat-changed-tests (ubuntu-latest)` and `repeat-changed-tests (windows-latest)` of
  `.github/workflows/check.yml`), and fails at the first run that fails. A run that would not fit the
  15-minute budget (judged by the longest run so far) is not started; the job then passes with a
  warning on the run summary, and the first run always happens. To try the same on your branch:
  `node scripts/repeat-changed-tests.mjs --runs 20` (`--base <ref>` picks the branch to compare with,
  `origin/main` by default; `--budget-minutes` changes the time limit).
- Once a week, and on request, `.github/workflows/repeat-tests.yml` runs the whole unit-test suite five times
  on both systems. It opens no issue; look at the list of its runs.

The layering of the packages and of the folders inside them, which `npm run lint` enforces, is described in
[architecture.md](architecture.md).

## Project layout

| Folder                  | Contents                                                                                                                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`         | Platform-independent logic and shared types: file formats, game rules, Auto, the time line edit model, layout presets, projects and the IPC contract                                         |
| `packages/server`       | Node-only logic: the library and imports, the local osu! installations, media assets, the helper client, star ratings and pp, the export queue and FFmpeg, the osu! API client, settings     |
| `packages/desktop`      | Electron main process, preload script, validation of every request a page sends, the hidden render window and the command line                                                               |
| `packages/web`          | The renderer (Vite, TypeScript, PixiJS): library, playback screen, studio, thumbnail workspace, export dialog, settings and the in-app manual; it also draws and encodes the exported videos |
| `packages/builtin-skin` | The skins that ship with the app, and what draws the pictures of built-in styles                                                                                                             |
| `helpers/ord-helper`    | The .NET helper that reads osu!lazer's database and computes star ratings and pp with osu!'s calculators (C#)                                                                                |
| `test-support`          | Helpers shared by the tests                                                                                                                                                                  |
| `e2e`                   | End-to-end tests (Playwright driving Electron)                                                                                                                                               |
| `site`                  | The user manual: Markdown pages and a VitePress setup                                                                                                                                        |
| `docs`                  | Development notes, architecture, releasing, and the style pack catalogue and schema                                                                                                          |
| `scripts`               | Development scripts (Node, cross-platform)                                                                                                                                                   |

## Data folder

What the application keeps of its own is stored in the library folder:

| Platform | Folder                                                                      |
| -------- | --------------------------------------------------------------------------- |
| Windows  | `%LOCALAPPDATA%\osu-replay-director\library`                                |
| Linux    | `$XDG_DATA_HOME/osu-replay-director/library` (default `~/.local/share/...`) |

The library folder can also be moved in Settings → Library → Location, which
moves the app's own files for you and leaves everything else in the old folder
(`packages/server/src/library/own-names.ts` lists what is the app's). What a move
is still to remove is kept in `library-move.json` in the settings folder. Set `ORD_DATA_DIR` to use a different folder (see
[Environment variables](#environment-variables)); the tests always use a
temporary one.

A folder in the library may be a link to another place. A link into osu!'s own
folders is never opened; about any other place the app asks once whether it is
only for the app, and keeps the answer as `linkedFolders` in `app-settings.json`.
A start waits up to 30 seconds for the drive of a link to answer, and says so
after 3; a library with a link that does not answer is not opened.
With `--export` and `ORD_DATA_DIR` nobody is asked: the start ends with a
message until the question was answered in the app.

Inside it:

- `songs/<id>/` holds each extracted beatmap set (plus a `meta.json` cache of
  its difficulties), and `skins/<id>/` each extracted skin. The id is the
  imported file's name without its extension; importing a file with the same
  name again replaces the earlier import.
- `replays/` holds each imported replay as `<id>.osr`, where the id comes from
  the file's contents (importing the same replay twice keeps one copy), and an
  `index.json` of their headers, which is rebuilt from the files when it is
  missing or damaged.
- `assets/` holds the pictures, videos and sounds added to a project, one file
  per content hash.
- `website-pictures/` holds the pictures of the osu! website that a project
  keeps with its data, one file per content hash. One no project or waiting
  export has named for 60 days is removed at a start.
- `projects/` holds the saved projects, one `<id>.json` file per version. A
  project moves to another computer as a `.ordproject` file: a zip of the
  version and the files it uses.
- `layout-presets/` holds the saved layout presets, one `.json` file each. A
  layout preset is shared as an `.ordlayout` file, a zip of the preset and the
  files it packs.
- `settings.json` holds the settings that follow the library; the settings of
  this computer are kept in the application's own settings folder.
- `.ord-import-tmp/` holds the imports in progress (left-overs of an import
  that was interrupted are removed on the next start).

The original `.osz` / `.osk` / `.osr` files are only read, never moved or
changed.

The osu! API client id and secret are entered in _Settings → osu! API_. The
secret is encrypted with the operating system's key store, never written in
clear text, and the application reads no environment file for it.

Every beatmap set and skin has a library id of the form `<source>:<id>`:
`imported:<id>` for imported items (the `<id>` above) and `builtin:<folder>`
for the built-in skins. Their files are served from
`ord://<source>/<songs|skins>/<id>/<file>`, for example
`ord://imported/songs/<id>/audio.mp3` or
`ord://builtin/skins/clean/hitcircle@2x.png`. Replays have library ids
`imported:<id>` as well and are served from `ord://imported/replays/<id>.osr`.

## Local osu! installations

The app also lists the beatmaps, skins and replays of osu! stable and
osu!lazer on the same computer. It finds them in their default places (on
Windows, stable through the registry as well), or in folders chosen in
_Settings → osu! folders_, where either can also be turned off. Both
are only ever read: nothing in them is created, changed or deleted.

- **stable**: `osu!.db` (the beatmap database stable writes when it exits),
  the folders of `Songs` it does not list yet, `Skins`, and the replays in
  `Data/r` and `Replays`. Account settings (`osu!.<user>.cfg`) are never read.
- **lazer**: its database `client.realm` is copied into the cache and read
  by a small .NET helper program (`helpers/ord-helper`); the files come from
  lazer's `files/` folder. Only `storage.ini` of lazer's settings is read
  (it says where the data was moved to). Without the helper, lazer's
  database cannot be read; what was read before is still listed.

The same beatmap set in several sources (its osu!standard difficulties have
the same MD5s) is listed once, under imported, stable or lazer in that order,
with the other sources shown as fainter labels; so is the same replay file.
Their library ids are `stable:<folder>` and `lazer:<id>`, served from
`ord://stable/...` and `ord://lazer/...` (replays from
`ord://<stable|lazer>/replays/<id>.osr`).

What was read is cached, so a start lists it at once and then only reads
what changed. The app checks for changes when its window gains focus and
every minute while the library is shown; _Rescan_ reads everything again.
The cache folder also holds the osu! API answers and profile pictures
(`osu-api/`, pictures in `osu-api/pictures/`), the star ratings and pp computed
so far (`performance/`), the temporary files of unfinished exports
(`export-temp/`) and the indexes of the local installations (`local/`). It can
be deleted at any time (Settings → Library also clears parts of it):

| Platform | Folder                                                         |
| -------- | -------------------------------------------------------------- |
| Windows  | `%LOCALAPPDATA%\osu-replay-director\cache`                     |
| Linux    | `$XDG_CACHE_HOME/osu-replay-director` (default `~/.cache/...`) |

The settings folder is Electron's own (`userData`). It holds the settings of
this computer (`machine-settings.json`: the volume, the encoder, the output
folder and the like), the state of the check for a newer version
(`update-check.json`), the osu! API client id and secret (the secret encrypted
with the system's keychain), the ffmpeg choice and the export queue, and
Chromium's own files. Do not share it: it holds the credentials. Back it up
with the library folder if you want to keep your settings:

| Platform | Folder                                                           |
| -------- | ---------------------------------------------------------------- |
| Windows  | `%APPDATA%\osu-replay-director`                                  |
| Linux    | `$XDG_CONFIG_HOME/osu-replay-director` (default `~/.config/...`) |

## Tests that need real data

Some tests need real beatmaps, skins or replays, which cannot be committed to
this repository for copyright reasons. They read them from the folder named by
`ORD_LOCAL_DATA` (default: a folder named `local` next to the repository
folder) and are skipped when the files are missing. The real beatmap sets and
skin are not found by fixed names: `real-data.manifest.json` in that folder
lists them (see below). Set `ORD_REQUIRE_LOCAL_DATA=1` to turn those skips into
failures (files marked optional in `test-support/local-data.ts` are still
skipped). Real-data tests that also need the helper then fail without its build as well, unless
`ORD_ALLOW_MISSING_HELPER=1` is set.

The tests that read your own osu! folders record every write the program's own process makes
below them (`test-support/write-trap.ts`; child processes and worker threads are not
watched) and fail if there was one, so osu! can stay open while they run.

The pictures of the manual site (`npm run site:shots`) show real beatmaps, and
the run fails without them: it never falls back to made-up data. They are
ranked osu!standard sets of osu! Featured Artists, packed as `.osz` files in a
`site-maps` folder of the local data folder, and its `manifest.json` names them
(its reader and the checks it makes are in `test-support/site-maps.ts`). It
also names the replay files and the profile picture of the one player in the
pictures, who agreed to be shown; a replay under another name than that of the
app's own sample profile (`packages/web/src/ui/api-sample.ts`) is refused. The
osu! API is never connected to an account: the profile is that sample, and the
other players of the leaderboard are made up. The pictures are published only
on the `gh-pages` branch.

`real-data.manifest.json` names the real files and what the tests expect of
them; it is never committed. Its shape:

```json
{
  "files": {
    "<key>": { "extension": ".osz", "nameIncludes": "part of the file name, lower case" }
  },
  "maps": {
    "<key>": {
      "title": "",
      "artist": "",
      "previewTime": 0,
      "difficulties": [
        {
          "version": "",
          "maxCombo": 0,
          "total": 0,
          "circles": 0,
          "sliders": 0,
          "spinners": 0,
          "difficultyMultiplier": 0
        }
      ]
    }
  },
  "skins": { "<key>": { "name": "", "author": "" } }
}
```

The keys are `realMapOsz` (a set with several difficulties), `realMapExtraOsz`
(a second set, optional; only `version` and `maxCombo` are read) and
`realSkinOsk` (`name` and `author` as in its `skin.ini`). The max combos come
from osu-tools. List the difficulties easiest first: the last one is used as the
hardest. Without the manifest the suites that use it are skipped, or
fail with `ORD_REQUIRE_LOCAL_DATA=1`.

## Machines without a usable GPU

Chromium no longer falls back to software WebGL by itself, so the app enables
SwiftShader (software WebGL) as a fallback: a working GPU is still used, and on
machines without one (virtual machines, WSL, CI) rendering falls back to the
CPU, which is much slower. On Linux without an X display (`DISPLAY`) and on WSL,
`npm run test:e2e` runs the app inside `xvfb-run` (install the `xvfb` package),
so that no window opens on your desktop; set `ORD_E2E_XVFB=1` to use it even when
a display is available. On WSL, `ORD_E2E_GPU=1` (needs the `libgl1-mesa-dri` package,
which has the d3d12 driver) draws on the Windows GPU instead and prints the renderer at the
start; a few tests keep SwiftShader on purpose, and a few allow slightly different pixels on a
GPU.

`ORD_E2E_WORKERS=2 npm run test:e2e` runs two files at a time, on Linux and on Windows. On Linux
each worker draws in a virtual display of its own; on Windows the windows of the tests are shown
without the focus and off the screens, so the workers share the desktop. A worker waits for
`ORD_E2E_MEM_GATE_GB` GB (default 3.5, the same on both systems) of available memory (`MemAvailable`
on Linux, the available physical memory on Windows) before it starts a file. The files that time
real playback or sound, or are the largest of the suite, are listed with
the reason in `e2e/serial-lane.json`; they run afterwards, one at a time. Without the variable
the files run one at a time, as before.

The files a worker runs share one process, so a file puts back what it changes there: it closes its
app and the programs it started, and restores the environment. A file that does not fails, with
what it left behind. The files with a time in `e2e/file-times.json` start first, the longest before
the others, so that a run with several workers does not end waiting for one long file. The times
only order the files: a wrong or missing one makes a run slower, never wrong. A run ends with a
summary of where its time went, which names a long file the list lacks.

Every run also writes Vitest's JSON report, with the time of
each test, to `out/e2e-report.json` (`out/e2e-report-parallel.json` and `-serial.json` with several
workers), or to the path in `ORD_E2E_REPORT`; the console output is the same.

## Audio capture (test builds)

A build made with `ORD_TEST_HOOKS=1` (for example `ORD_TEST_HOOKS=1 npm run build`, then `npm start`) can record what it plays, to find a
sound that should not be there. It keeps the last 30 s of three streams as raw samples, each at its
audio context's sample rate (the preview's is 48 kHz; the player's is the output device's):

- `preview-worklet`: what the preview's audio worklet outputs;
- `preview-listening`: the same after the listening volume, what the preview sends to the speakers;
- `player-master`: the player's main output (its music and hit sounds).

It also keeps a timeline of what the page did: loudness measures, normalisation gain changes, play
and pause, the project being written and the header's save state, the preview being made again,
the listening volume being set and the player's music starting and stopping. Every event carries
`performance.now()` and the `currentTime` of both audio contexts, so the streams can be lined up.

Press **Ctrl+Alt+Shift+D** in the app. It writes a folder `audio-captures/<time>` inside the
application's logs folder (the one "Open logs folder" shows; nothing is written anywhere else) and
shows its path in a toast:

- one 32-bit float stereo WAV per stream (`preview-worklet.wav`, `preview-listening.wav`,
  `player-master.wav`; a preview made again leaves the earlier one as `…-previous.wav`);
- `events.json`: the events, the two clocks and each stream's start frame, length and gaps;
- `summary.txt`: for each stream, the 10 ms blocks whose RMS is more than 6 dB above the median
  of the surrounding 2 s, joined into runs, with their time (the stream's audio context time) and level.

Builds without `ORD_TEST_HOOKS=1` contain none of this: the renderer leaves out the capture code and
its worklet (a unit test builds the pages both ways and looks for them), and the main process,
which is bundled with the same variable, refuses `app.saveCapture` (the one call that writes the files).
A build made with the variable leaves an empty `.test-hooks-build` file in the output folders of the
renderer and of the main process (a build without it removes the file), and `npm run dist` refuses
to package a folder that has one, unless `--allow-test-hooks` is given for a package made only for testing.
`npm run test:e2e` builds with the variable and rebuilds both without it when it ends.

## Environment variables

None of these are needed for normal use. The first table lists the ones a contributor may want:
where the app keeps its files, where the tests find real data and tools, and how the end-to-end
tests are run on a machine without a spare display or GPU.

| Variable                   | Used by                                      | Effect                                                                                                                                                                                                       |
| -------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ORD_DATA_DIR`             | the app                                      | Folder of the library (imported items, projects, media, layout presets) instead of the platform default; not in an osu! folder                                                                               |
| `ORD_USER_DATA_DIR`        | the app                                      | Electron's own settings folder instead of the platform default (not in a packaged app)                                                                                                                       |
| `ORD_CACHE_DIR`            | the app                                      | Cache folder (what can be rebuilt: the local installations, osu! API answers, computed pp) instead of the platform default; not in an osu! folder                                                            |
| `ORD_STABLE_PATH`          | the app                                      | osu! stable folder to read, instead of the settings and detection (for tests)                                                                                                                                |
| `ORD_LAZER_PATH`           | the app                                      | osu!lazer data folder to read, instead of the settings and detection (for tests)                                                                                                                             |
| `ORD_HELPER_PATH`          | the app                                      | Another helper executable (only when run from the repository, never in a packaged app)                                                                                                                       |
| `ORD_EXPORT_PROFILE`       | the app                                      | `1` is the measuring mode of exports: each export writes how long every step of every frame took to the app's log folder                                                                                     |
| `ORD_MUTE_AUDIO`           | the app                                      | `1` mutes all sound (the end-to-end tests set it)                                                                                                                                                            |
| `ORD_DEV_SERVER_URL`       | the app                                      | Loads the page from this local Vite dev server (`npm run dev` sets it; must be `http://` on the local machine; not in a packaged app)                                                                        |
| `ORD_WEB_PORT`             | `npm run dev`                                | Port of the Vite dev server (default 5173)                                                                                                                                                                   |
| `ORD_E2E_XVFB`             | `npm run test:e2e`                           | `1` runs the app inside `xvfb-run` even when a display is available (Linux)                                                                                                                                  |
| `ORD_E2E_GPU`              | `npm run test:e2e`                           | `1` (WSL only) draws the tests' WebGL on the Windows GPU through Mesa's d3d12 driver instead of SwiftShader; falls back, with a message, when `/dev/dxg` or the driver is missing                            |
| `ORD_E2E_REPORT`           | `npm run test:e2e`                           | Path of the JSON report of the test times (default `out/e2e-report.json`; with several workers the lane's name goes before the extension)                                                                    |
| `ORD_E2E_GPU_ADAPTER`      | `npm run test:e2e`                           | Part of the name of the GPU `ORD_E2E_GPU` uses (default `NVIDIA`)                                                                                                                                            |
| `ORD_E2E_WORKERS`          | `npm run test:e2e`                           | A number above 1 (at most 4; on Linux in virtual displays, and on Windows) runs the files that may share the machine on that many workers, then the files of `e2e/serial-lane.json` one at a time; default 1 |
| `ORD_LOCAL_DATA`           | `npm test`                                   | Folder with the real-world test data (default: `local` next to the repository folder)                                                                                                                        |
| `ORD_REQUIRE_LOCAL_DATA`   | `npm test`                                   | `1` makes a missing real-data file a failure instead of a skip                                                                                                                                               |
| `ORD_REQUIRE_HELPER`       | `npm test`                                   | `1` makes a missing helper build a failure instead of a skip                                                                                                                                                 |
| `ORD_ALLOW_MISSING_HELPER` | `npm test`                                   | `1` lets the real-data suites that need the helper skip without it under `ORD_REQUIRE_LOCAL_DATA=1`                                                                                                          |
| `ORD_FFMPEG_PATH`          | `npm test`                                   | The `ffmpeg` the tests that encode or check videos run (default: the one on `PATH`)                                                                                                                          |
| `ORD_FFPROBE_PATH`         | `npm test`                                   | The `ffprobe` those tests run (default: the one on `PATH`)                                                                                                                                                   |
| `ORD_REQUIRE_FFMPEG`       | `npm test`, `node scripts/smoke-package.mjs` | `1` makes a missing ffmpeg or ffprobe a failure instead of a skip (also in the packaged-app smoke test)                                                                                                      |
| `VITEST_MAX_WORKERS`       | `npm test`                                   | Most test files run at once (default 4; the suites are CPU-heavy)                                                                                                                                            |

### Per-test knobs

The rest switch one test or tool on, or tune it: baselines to record, folders to keep pictures in,
test doubles the end-to-end tests stand in for the real thing, search sizes.

| Variable                       | Used by                                               | Effect                                                                                                                                                                                                   |
| ------------------------------ | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ORD_VIDEO_DIR`                | the app                                               | Default folder of exported videos instead of `<Videos>/osu-replay-director` (not in a packaged app; for tests)                                                                                           |
| `ORD_TEST_TRASH_DIR`           | the app                                               | Deleted items move to this folder instead of the system's trash (never in a packaged app; for tests)                                                                                                     |
| `ORD_TEST_EXPORT_WORKER`       | the app                                               | `1` lets the end-to-end tests stand in for the render window (never in a packaged app)                                                                                                                   |
| `ORD_TEST_HOLD_SERVICES`       | the app                                               | `1` holds the services back (the library and the rest) until the test calls `ordTestReleaseServices()` in the main process, to look at the window while they are not there yet (never in a packaged app) |
| `ORD_TEST_SYSTEM_THEME`        | the app                                               | `dark` or `light` sets the system's light or dark setting that the app sees (`nativeTheme.themeSource`), to start it under the setting the last run did not have (never in a packaged app)               |
| `ORD_TEST_QUIT_WAIT_MS`        | the app                                               | Shortens the time a quit waits for services that are still being built (ten seconds; never in a packaged app; for tests)                                                                                 |
| `ORD_TEST_STARTUP_LIMIT_MS`    | the app                                               | Shortens the time the services may take to start (ten minutes), and reports a failed start on stderr instead of in a message box (never in a packaged app; for tests)                                    |
| `ORD_TEST_BACKGROUND_WINDOWS`  | the app                                               | `1` keeps the app's windows off the screens and without the focus, so that tests do not disturb the person at the machine (not in a packaged app)                                                        |
| `ORD_TEST_UPDATE_RESPONSE`     | the app                                               | A file holding the answer of the releases page, for the update check to read instead of asking GitHub (not in a packaged app; for tests)                                                                 |
| `ORD_TEST_HOOKS`               | `npm run build`                                       | `1` builds the renderer with the read-only state hook the end-to-end tests read (`npm run test:e2e` sets it)                                                                                             |
| `ORD_DESKTOP_OUT_DIR`          | `npm run build` (desktop)                             | Folder the main process is built into instead of `packages/desktop/dist` (for tests)                                                                                                                     |
| `ORD_DESKTOP_DIST`             | `npm run dist`                                        | Main process build to check and package instead of `packages/desktop/dist` (for tests)                                                                                                                   |
| `ORD_E2E_ALLOW_DISPLAY`        | `npm run test:e2e`                                    | `1` (WSL only) does not run the app inside `xvfb-run` and does not refuse the real display: windows open on it                                                                                           |
| `ORD_POP_LATENCY`              | the loudness pop e2e test                             | The output latency, in seconds, the test fakes for the audio context (default 0)                                                                                                                         |
| `ORD_E2E_ALLOW_FOCUS`          | `npm run test:e2e`                                    | `1` (Windows only) lets the pointer-lock check focus the test window, which brings it in front of whoever is at the machine                                                                              |
| `ORD_E2E_MEM_GATE_GB`          | `npm run test:e2e`                                    | With several workers: GB of available memory a worker waits for before it starts a test file (default 3.5, on Linux and on Windows); it protects the start of a file only, the workers do not coordinate |
| `ORD_E2E_MEM_GATE_MINUTES`     | `npm run test:e2e`                                    | With several workers: how long a worker waits for that memory (default 20); when it runs out the run stops, and the files after it fail at once                                                          |
| `ORD_E2E_NO_ZSCALE`            | `npm run test:e2e`                                    | `1` runs the HDR conversion test on an ffmpeg without tone mapping, as on a computer whose ffmpeg lacks `zscale`                                                                                         |
| `ORD_FRAME_BASELINE`           | `npm run test:e2e`                                    | `record` or `compare`: draws frames of default projects and stores or checks their hashes (`default-frames.e2e.ts`; without it that suite is skipped)                                                    |
| `ORD_FRAME_CASES_DIR`          | `scripts/frame-compare.mjs`                           | Folder of `cases.json` and `projects/` (default: `frame-baselines` in the local data folder)                                                                                                             |
| `ORD_FRAME_CASES`              | `npm run test:e2e`                                    | Comma-separated ids of the frame baseline cases to run (default: all)                                                                                                                                    |
| `ORD_FRAME_OVERWRITE`          | `npm run test:e2e`                                    | `1` lets `record` replace a case that already has a baseline                                                                                                                                             |
| `ORD_FRAME_ALLOW`              | `npm run test:e2e`                                    | `baseline` lets frames inside the spans recorded with the baseline differ                                                                                                                                |
| `ORD_FRAME_ALLOW_FILE`         | `npm run test:e2e`                                    | A JSON file of more spans whose frames may differ                                                                                                                                                        |
| `ORD_FRAME_SHORTER`            | `npm run test:e2e`                                    | `<case>:<frames>` pairs, comma-separated: a video may have this many frames fewer than its baseline                                                                                                      |
| `ORD_FRAME_PLAYBACK`           | `npm run test:e2e`                                    | A JSON object of on/off and numeric playback settings (such as `{"cursorSize":1.5}`) stored in each case's app before its project is made: tells the pictures of a changed default from any other change |
| `ORD_FRAME_MIXPLAN`            | `npm run test:e2e`                                    | `strict` also compares the song and the fades of the mix plan                                                                                                                                            |
| `ORD_FRAME_PICTURES`           | `npm run test:e2e`                                    | Frame numbers, comma-separated, whose pictures are kept when their stretch differs                                                                                                                       |
| `ORD_FRAME_CONTROL_ACCENT`     | `npm run test:e2e`                                    | A colour `#rrggbb` set as the accent of each case's results card after its project opens: a control run that must differ from the baseline                                                               |
| `ORD_FRAME_CONTROL_SKIN`       | `npm run test:e2e`                                    | A skin id such as `builtin:flat` set as the skin of the last playfield clip of each case after its project opens: a control run that must differ from the baseline                                       |
| `ORD_EXPORT_FRAMES_DIR`        | `npm run test:e2e`                                    | Folder the export tests write their sample frames to (default: under `test-results/e2e`)                                                                                                                 |
| `ORD_THUMB_EVIDENCE`           | `npm run test:e2e` (`e2e/thumbnail-sets-real.e2e.ts`) | A folder to keep the 1280 × 720 PNGs of every set's thumbnail in (four results each, on a real replay); without it they are only checked                                                                 |
| `ORD_MODEL_SCHEDULES`          | `npm test`                                            | How many random schedules the model test of the local sources runs (default 300)                                                                                                                         |
| `ORD_MODEL_FIRST_SEED`         | `npm test`                                            | The seed of that test's first schedule (default 1), to rerun a failing one                                                                                                                               |
| `ORD_UPDATE_NATURAL_GOLDEN`    | `npm test`                                            | `1` rewrites the stored output of Auto's golden-path and digest tests instead of comparing with it                                                                                                       |
| `ORD_UPDATE_STORYBOARD_DIGEST` | `npm test`                                            | `1` rewrites the stored digests of the storyboard decoder's output instead of comparing with them                                                                                                        |
| `ORD_UPDATE_JUDGEMENT_DIGESTS` | `npm test`                                            | `1` rewrites the stored digests of the engine's events on the local replay sets (kept in the local data folder)                                                                                          |
| `ORD_AUTO_REAL_STRIDE`         | `npm test`                                            | Auto's real-beatmap check plays every this many beatmaps of the records (default 25; `1` plays them all)                                                                                                 |
| `ORD_PROPERTY_SEEDS`           | `npm test`                                            | How many random sequences of edits the time line edit tests run (default 40; more for a longer search)                                                                                                   |
| `ORD_CONVERT_LOG`              | `npm test`                                            | A file the real-data conversion test appends its timings to (default: none)                                                                                                                              |
| `ORD_AUDIT_TIMEOUT_MS`         | `npm run audit:deps`                                  | Milliseconds to wait for the registry before the audit counts it as out of reach (default 60000)                                                                                                         |
| `ORD_REQUIRE_AUDIT`            | `npm run audit:deps`                                  | `1` makes a registry that cannot be reached fail the audit instead of passing with a warning (the audit workflow and the release workflow set it)                                                        |
| `ORD_REAL_TRASH`               | `npm run test:e2e`                                    | `1` makes the Media tab test also delete a file into the system's real trash (always on Windows)                                                                                                         |
| `ORD_FINGERPRINT_DIR`          | `npm run test:e2e`                                    | Folder the export tests write a fingerprint of every finished export to (drawn pixels, mixed sound), to compare two builds with `scripts/compare-fingerprints.mjs`                                       |
| `ORD_MEDIA_REPORT`             | `npm run test:e2e`                                    | File the media tests append the numbers they measure to (lags, differences, memory), one line each                                                                                                       |
| `ORD_CARD_SHOTS_DIR`           | `npm run test:e2e`                                    | Folder the card pictures test writes to; the test runs only when it is set                                                                                                                               |
| `ORD_LOOK_SHOTS_DIR`           | `npm run test:e2e`                                    | Folder the look checks save the frames and the sheets of every built-in look to, and the edge checks the enlarged edges; without it they save nothing                                                    |
| `ORD_PIE_LABEL`                | `npm run test:e2e`                                    | Name of the progress pie picture the HUD test keeps (default `after`), to compare two builds                                                                                                             |
| `ORD_SITE_SHOTS`               | `npm run site:shots`                                  | Set by that script: makes `site-screenshots.e2e.ts` take the pictures of the manual site                                                                                                                 |
| `ORD_SMOKE_ARGS`               | `node scripts/smoke-package.mjs`                      | Space-separated command-line switches for the packaged app, e.g. `--no-sandbox` on a hosted CI runner                                                                                                    |
| `ORD_SMOKE_TIMEOUT_MS`         | `node scripts/smoke-package.mjs`                      | Milliseconds the whole smoke run may take before it stops the app and fails (default 900000, 15 minutes)                                                                                                 |

The end-to-end tests also read a few variables that the scripts set for
themselves (`ORD_E2E_XVFB_ACTIVE`, `ORD_E2E_LANE`, `ORD_E2E_DISPLAYS` and `ORD_E2E_RUN_ID`, which a run with several workers sets for each pass, each worker and the run, `ORD_E2E_TIMES_FILE`, where a run keeps the times of its files for its summary, `ORD_HELPER_FIXTURES`, `ORD_SCENE_HARNESS`,
`ORD_TEST_COUNT_SERVED`, which makes the app count the bytes `ord://` serves, and
`ORD_SMOKE_IN_XVFB`, which the smoke script sets when it runs itself in a virtual display).
None of them is needed to run the tests.

The tests save the screenshots they take for people to look at only when asked,
as a run takes hundreds: `ORD_E2E_SHOTS=1` saves them to `test-results/e2e`, and
`ORD_E2E_SHOTS_DIR=<folder>` to that folder as well. A test that checks nothing
else runs only then. What a failed comparison drew is always kept in
`test-results/e2e`.
