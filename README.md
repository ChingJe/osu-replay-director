# osu-replay-director

A replay video studio for osu!standard. Play stable and lazer replays or an
Auto run, arrange every on-screen element freely, and render the result to a
video.

**User guide:** <https://chingje.github.io/osu-replay-director/>

> **Status:** early development. The app reads the beatmaps, skins and
> replays of osu! stable and osu!lazer installations (read-only) or imports
> them (`.osz`, `.osk`, `.osr`), plays Auto or a replay, judged by the rules of
> the client that recorded it, with star ratings and pp from osu!'s own
> calculators, and can fetch a replay with your own osu! API client. For a
> video, the studio arranges elements, tracks, clips and sound on a time line,
> keeps the work as projects and shareable layout presets, and exports MP4
> with the built-in encoder or FFmpeg (also from the command line:
> `osu-replay-director --export`, `--help` lists the options). The user guide
> above covers every screen.

## Auto's natural cursor

Auto plays in one of three cursor styles: lazer's straight moves, a curving
"dancer", or a natural cursor modelled on measurements of top players'
replays. In the player, **Auto options** opens the natural cursor's panel:

- **Cursor feel**: Conservative (the default), Like players, Smooth, Snappy
  or Loose. Changing any option shows the preset as Custom, with a reset.
- **Keys and seed**: Hybrid, Single tap or Alternate; each seed is one
  virtual player.
- **Main options**: anticipation (how far the cursor heads for an object
  before it appears), jump arc, departure angle spread, wait activity and
  slider follow.
- **Advanced**: the share of each kind of wait, the motion at rest, jump
  speeds and scatter, stream jitter and spacing, the lean off a slider and
  the anticipation's limits.

Each slider marks where players are (10th to 90th percentile and the
median) and the default. The options change how the cursor travels between
presses; the scatter options also move where it presses, always within
0.85 of the circle's radius from its centre. No option changes when it
presses, and every object stays a 300 with full combo; the same seed and
options always give the same play. A change regenerates the play at once,
off the main thread, and the settings are remembered.

## Not supported yet

- Beatmap storyboards and background videos: the parser skips them.
- The judgement of a few lazer fun mods: the replay plays, but its results
  may differ from the game.

## Download and install

Packages are on the [releases page](https://github.com/ChingJe/osu-replay-director/releases).
They are not code-signed, and nothing is installed system-wide.

**Requirements:** a 64-bit Windows 10 or 11, or a recent 64-bit Linux desktop distribution, and a graphics driver with WebGL 2. Everything the app
needs is in the package, the .NET runtime of the helper included. FFmpeg is optional: install it
yourself to export with a hardware encoder. macOS is not supported.

**Windows** (`osu-replay-director-<version>-win-x64.zip`):

1. Right-click the zip and choose Extract All… (any folder you can write to will do).
2. Run `osu-replay-director.exe` from the extracted folder.
3. Windows SmartScreen may say it protected your PC the first time, because the app is not
   signed: choose More info, then Run anyway.
4. To update, download the new zip and replace the folder. Your library, settings and cache are kept
   elsewhere (see the folder tables below), so replacing or deleting the folder loses nothing.

**Linux** (`osu-replay-director-<version>-linux-x64.tar.gz`):

1. Extract it anywhere you can write to: `tar -xzf osu-replay-director-*-linux-x64.tar.gz`.
2. Where unprivileged programs may not create user namespaces (recent Ubuntu, for example),
   the app's sandbox needs its helper program set up once. Run this in the extracted folder
   (it asks for your password):
   `sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox`.
   If you skip it there, the app stops at start with a message saying that `chrome-sandbox`
   must be owned by root and have mode 4755.
3. Run `./osu-replay-director` inside the extracted folder.
4. To update, download the new archive and replace the folder. Your data is kept elsewhere (see
   the folder tables below).

**Checking for updates:** the app looks at this project's releases page when it starts, at most
once a day, and shows a notice with a link when a newer version is out. It never downloads or
installs anything. It is the only connection the app makes by itself besides the osu! API, and
you can turn it off in Settings → General → Check for updates (with it off, the app sends
nothing).

## Development

Want to contribute? Please read [CONTRIBUTING.md](CONTRIBUTING.md) first: open an issue before you
start a pull request.

Requirements: [Node.js](https://nodejs.org/) 24 or later (with npm). Windows and
Linux are supported; macOS is not. Reading osu!lazer's database and computing
star ratings and pp also need the .NET helper (`helpers/ord-helper`, which
runs osu!'s own difficulty and performance calculators), built with the
[.NET SDK](https://dotnet.microsoft.com/download) 10 or later. The SDK is
optional: without it the helper's build and tests are skipped with a warning,
and the rest of the application works as before.

```sh
npm ci              # install dependencies (Electron is downloaded on first launch)
npm run dev         # run the app with hot reload (Vite dev server + Electron)
npm start           # build and run the production version (add `-- --devtools` for F12's developer tools)
npm test            # every Vitest test, the real-data suites included
npm run test:unit   # the same without the slow real-data suites (*-real.test.ts, *-real-data.test.ts)
npm run test:helper # build the .NET helper and run its tests (needs the .NET SDK)
npm run test:e2e    # build, then drive the app with Playwright
npm run typecheck   # type-check every package
npm run build       # build the renderer, the main process and the helper
npm run site:dev    # the user manual site, with hot reload (site/)
npm run site:build  # build the manual site into site/.vitepress/dist (also fails on broken links)
npm run site:shots  # take the manual's pictures (site/public/screenshots/, not versioned) by driving the app on made-up data
npm run site:publish # build the manual site and, with `-- --push`, force-push it to the gh-pages branch (a dry run without the flag; refuses while pictures are missing)
npm run lint        # formatting, lint rules, package and folder boundaries, unused code, file sizes
npm run format      # rewrite files in the project's formatting
npm run audit:deps  # fail on known high or critical vulnerabilities in the dependencies (needs the npm registry)
npm run check       # typecheck + lint + site build + dependency audit + helper tests + every Vitest test (run before committing)
```

`npm run test:helper` also saves the small synthetic lazer databases that
the application's helper tests read, so run it (or `npm run check`) before
`npm test` on a fresh checkout.

`node scripts/verify-replays.mjs <replay folder> --songs <Songs folder>`
measures how well the engine reproduces real replays: it plays every `.osr`
of the folder on its beatmap (found by MD5 in an osu! stable `Songs` folder)
and compares the judgement counts, max combo and score with each replay's
header. Run it with `--help` for the options.

`node scripts/make-media-samples.mjs` makes small synthetic media files with
your ffmpeg (a recording in Matroska, a fragmented MP4, an HDR movie with a
turn tag, ProRes, WebM, sound files, ...) in `media-samples` of the local data
folder, with ffprobe's answer for each in a `manifest.json`; the tests of the
media readers compare what they find with it. `--long` also makes a two-hour
recording and other large files.

### Code checks

`npm run lint` runs these checks; each also has its own script:

| Script                | Tool                                   | Checks                                                                                                                                                                                                           |
| --------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint:format` | [Prettier](https://prettier.io/)       | Formatting (`npm run format` fixes it)                                                                                                                                                                           |
| `npm run lint:code`   | [Biome](https://biomejs.dev/) (linter) | Likely bugs and the dependency direction between packages and between folders (`biome.jsonc`)                                                                                                                    |
| `npm run lint:unused` | [knip](https://knip.dev/)              | Unused files, exports and dependencies (`knip.json`)                                                                                                                                                             |
| `npm run lint:size`   | `scripts/check-file-size.mjs`          | Files longer than 800 lines in source (`packages/*/src`, `helpers/*/src` and `helpers/*/tools`) or 1,500 in tests (`packages/*/test`, `helpers/*/tests` and `e2e`) (`file-size.config.json`)                     |
| `npm run lint:layers` | `scripts/check-folder-layers.mjs`      | The folders of `packages/web/src` and `packages/server/src` against the tiers in each package's `folder-tiers.json`: every folder is in a tier, and `biome.jsonc` bans each tier's imports of the tiers above it |

`npm run audit:deps` (run by `npm run check`, not by `npm run lint`) asks the
npm registry for known high or critical vulnerabilities in the dependencies
(`scripts/audit.mjs`); without a connection it warns and passes.

Packages may depend on each other only in this direction: `server` uses `core`;
`desktop` uses `core` and `server` (and `builtin-skin` in a test that checks it
serves the generated skins); `web` uses `core` only and reaches the main process
through `window.ord`; `builtin-skin` imports no other package. `core` and the
renderer code in `packages/web/src` do not import Node.js modules.

Inside `core` the folders are layered the same way: the leaf modules
(`types.ts`, `mods.ts`, `math.ts`, `text.ts`, `file-names.ts`,
`safe-names.ts`, `scene-kinds.ts`, `field-checks.ts`, `text-template.ts`,
`asset-refs.ts`, `asset-magic.ts`) and the file readers `images/`, `sound/` and
`media/`, with `beatmap/` and `skin/`, come first, then `objects/`, `rules/`,
`game/` and `replay/`, and `auto/`, `hud/` and `assist/` on top; the lint keeps
each lower layer from importing the ones above it. The rest of `core` builds
on any of these layers: the IPC contract (`api*.ts`: types, constants,
channel lists and their guards), `grades.ts`, `export/`, `edit/` (the time line),
`scenes/`, `widgets/`, `thumbnail/`, `library/` (library ids and `ord://`
URLs), `osu-api/` (profile picture URLs and score links) and `project/` (ids,
metadata, versions and the `.ordproject` archive of a project); the lint
keeps the layers up to `replay/` from importing it. The video's design data
is layered as well: `theme/` (the component theme), then `styles/` (element
types, the style registry, option schemas and the reference frame that boxes
are placed in), which `export/`, `edit/`, `scenes/`, `widgets/`, `thumbnail/`,
`library/` and `osu-api/` build on; `layout-preset/` (built-in and saved
layout presets) builds on those, and only `project/` (its archive packs layout
presets), the IPC contract and the package entry build on `layout-preset/`.

`style-pack/` holds the style pack format (the manifest, its expression
language, the validator, the evaluator) and the built-in packs; it builds on
`styles/`. Every built-in info element, scene card and
thumbnail is such a pack; only the skin's own looks, the playfield, the
countdown and the video are drawn natively by the renderer. In the code a
"widget" (`widgets/`) is one of the data feeds the info elements' packs read
(pp, stars, strain, leaderboard, player info...), not something that draws.

Inside `server` the folders are layered the same way
(`packages/server/folder-tiers.json`), lowest first: `fs/` (atomic writes,
file locks, hashing, zip and JSON guards) `logging/` (the application's log file) and `net/` (the limits of an HTTP exchange); `model/` (how the library stores
beatmap sets, skins and replays), `assets/` (the media files a user adds),
`helper/`, `ffmpeg/`, `media/` (the inspection of media files in a worker thread) and `settings/` (the settings store and the check for a newer version); `import/`, `installs/` (the local osu!
installations), `osu-api/` and `style-packs/` (the installed style packs); `library/`, which composes the model, the
importer and the installations; then the services `performance/`, `export/`,
`layout-presets/` and `projects/`. The modules at the top of
`packages/server/src` (`data-dir.ts`, `errors.ts`, `ord-url.ts`, ...) import no
folder; `app-services.ts` and `index.ts` bring them together.

Inside `web` the folders are layered too, lowest first, and a folder may
import only the ones before it (types included): the building blocks
(`render/`, `audio/`, `skin/`, `library/`, `keys/`, `geometry/`, `fonts/`); `prefs/`;
`assets/`, `playback/` and `scenes/`; `project/` (what a project is and how it
is stored and edited); `layout-presets/`; `export/`; then the interface:
`ui/`, then `help/`, `layout-presets-ui/` and `export-ui/`, then `thumbnail/`,
then the screens `studio/`, `settings/`, `shell/` and `play/`.
The tiers are listed in `packages/web/folder-tiers.json`, and
`npm run lint:layers` fails for a folder that is in none. The modules at
the top of `packages/web/src` (`ipc.ts`, `dom.ts`, `messages.ts`, ...) are
shared by every folder and import none. Everything up to `export/` also runs in
the hidden render window, without any interface. That window loads a page of
its own (`packages/web/export.html`, entry `src/export-main.ts`) rather than the
main window's (`index.html`, entry `src/main.ts`). The lint checks only direct
imports; the build checks the rest: it fails when the export page bundles any
module of the interface folders (`play/`, `shell/`, `settings/`, `studio/`,
`thumbnail/`, `ui/`, `export-ui/`, `layout-presets-ui/` or `help/`), however
indirectly. Type-only imports, which leave nothing in the build, are fine
there.
`biome.jsonc` explains these layers in its comments. An override's
`noRestrictedImports` replaces the options of any earlier override that
matches the same file instead of adding to them, so each of these folder rules
repeats the list of packages its package must not import.

A file that has to stay over the size limit for now is listed in
`file-size.config.json` with the reason.

An export of a package's entry point that only
other packages' tests use is tagged `@internal`, which knip's production check
accepts.

### Project layout

| Folder                  | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`         | Platform-independent logic and the types shared by every process: the beatmap, skin and replay formats, the game rules and Auto, the time line edit model (`src/edit`), layout presets and projects, and the IPC contract (`src/api.ts`, `src/api-*.ts`)                                                                                                                                                                                              |
| `packages/server`       | Node-only logic, in the layers above: the library and imports, the local osu! installations (`src/installs`), the media assets, projects and layout presets stored in the library (`src/assets`, `src/projects`, `src/layout-presets`), the helper's client (`src/helper`), star ratings and pp (`src/performance`), the export queue and FFmpeg (`src/export`, `src/ffmpeg`), the osu! API client (`src/osu-api`), the settings files, `ord://` URLs |
| `packages/desktop`      | Electron main process, preload script, the check of every request a page sends (`src/validate-*.ts`), the hidden render window and the command line                                                                                                                                                                                                                                                                                                   |
| `packages/web`          | The renderer (Vite, TypeScript, PixiJS): the library screen (`src/shell`), the player (`src/play`) with the studio around it (`src/studio`: monitor, inspector, time line, mixer, media, versions), the thumbnail workspace (`src/thumbnail`), the export dialog and queue (`src/export-ui`), the settings and the in-app manual (`src/settings`, `src/help`); it also draws and encodes the exported videos (`src/export`)                           |
| `packages/builtin-skin` | The skins that ship with the app                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `helpers/ord-helper`    | The .NET helper that reads osu!lazer's database and computes star ratings and pp with osu!'s calculators (C#)                                                                                                                                                                                                                                                                                                                                         |
| `test-support`          | Helpers shared by the tests                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `e2e`                   | End-to-end tests (Playwright driving Electron)                                                                                                                                                                                                                                                                                                                                                                                                        |
| `site`                  | The user manual: Markdown pages and a VitePress setup (spec pages include files of `docs/`)                                                                                                                                                                                                                                                                                                                                                           |
| `docs`                  | Reference documents readable on GitHub: the style pack catalogue and schema                                                                                                                                                                                                                                                                                                                                                                           |
| `scripts`               | Development scripts (Node, cross-platform)                                                                                                                                                                                                                                                                                                                                                                                                            |

The renderer runs sandboxed and talks to the main process only through
`window.ord` (see `OrdBridge` in `packages/core/src/api.ts`). Library and skin
files are read with `fetch()` from `ord://` URLs, served by the main process.

### Data folder

What the application keeps of its own is stored in the library folder:

| Platform | Folder                                                                      |
| -------- | --------------------------------------------------------------------------- |
| Windows  | `%LOCALAPPDATA%\osu-replay-director\library`                                |
| Linux    | `$XDG_DATA_HOME/osu-replay-director/library` (default `~/.local/share/...`) |

The library folder can also be moved in Settings → Library → Location, which
moves the files for you. Set `ORD_DATA_DIR` to use a different folder (see
[Environment variables](#environment-variables)); the tests always use a
temporary one.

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

### Local osu! installations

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

### Tests that need real data

Some tests need real beatmaps, skins or replays, which cannot be committed to
this repository for copyright reasons. They read them from the folder named by
`ORD_LOCAL_DATA` (default: a folder named `local` next to the repository
folder) and are skipped when the files are missing. The real beatmap sets and
skin are not found by fixed names: `real-data.manifest.json` in that folder
lists them (see below). Set `ORD_REQUIRE_LOCAL_DATA=1` to turn those skips into
failures (files marked optional in `test-support/local-data.ts` are still
skipped). Real-data tests that also need the helper then fail without its build as well, unless
`ORD_ALLOW_MISSING_HELPER=1` is set.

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

### Machines without a usable GPU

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

### Environment variables

None of these are needed for normal use.

| Variable                       | Used by                                      | Effect                                                                                                                                                                            |
| ------------------------------ | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ORD_DATA_DIR`                 | the app                                      | Folder of the library (imported items, projects, media, layout presets) instead of the platform default                                                                           |
| `ORD_USER_DATA_DIR`            | the app                                      | Electron's own settings folder instead of the platform default (not in a packaged app)                                                                                            |
| `ORD_CACHE_DIR`                | the app                                      | Cache folder (what can be rebuilt: the local installations, osu! API answers, computed pp) instead of the platform default                                                        |
| `ORD_STABLE_PATH`              | the app                                      | osu! stable folder to read, instead of the settings and detection (for tests)                                                                                                     |
| `ORD_LAZER_PATH`               | the app                                      | osu!lazer data folder to read, instead of the settings and detection (for tests)                                                                                                  |
| `ORD_HELPER_PATH`              | the app                                      | Another helper executable (only when run from the repository, never in a packaged app)                                                                                            |
| `ORD_VIDEO_DIR`                | the app                                      | Default folder of exported videos instead of `<Videos>/osu-replay-director` (not in a packaged app; for tests)                                                                    |
| `ORD_TEST_TRASH_DIR`           | the app                                      | Deleted items move to this folder instead of the system's trash (never in a packaged app; for tests)                                                                              |
| `ORD_TEST_EXPORT_WORKER`       | the app                                      | `1` lets the end-to-end tests stand in for the render window (never in a packaged app)                                                                                            |
| `ORD_EXPORT_PROFILE`           | the app                                      | `1` is the measuring mode of exports: each export writes how long every step of every frame took to the app's log folder                                                          |
| `ORD_TEST_BACKGROUND_WINDOWS`  | the app                                      | `1` keeps the app's windows off the screens and without the focus, so that tests do not disturb the person at the machine (not in a packaged app)                                 |
| `ORD_TEST_UPDATE_RESPONSE`     | the app                                      | A file holding the answer of the releases page, for the update check to read instead of asking GitHub (not in a packaged app; for tests)                                          |
| `ORD_MUTE_AUDIO`               | the app                                      | `1` mutes all sound (the end-to-end tests set it)                                                                                                                                 |
| `ORD_DEV_SERVER_URL`           | the app                                      | Loads the page from this local Vite dev server (`npm run dev` sets it; must be `http://` on the local machine; not in a packaged app)                                             |
| `ORD_WEB_PORT`                 | `npm run dev`                                | Port of the Vite dev server (default 5173)                                                                                                                                        |
| `ORD_TEST_HOOKS`               | `npm run build`                              | `1` builds the renderer with the read-only state hook the end-to-end tests read (`npm run test:e2e` sets it)                                                                      |
| `ORD_E2E_XVFB`                 | `npm run test:e2e`                           | `1` runs the app inside `xvfb-run` even when a display is available (Linux)                                                                                                       |
| `ORD_E2E_ALLOW_DISPLAY`        | `npm run test:e2e`                           | `1` (WSL only) does not run the app inside `xvfb-run` and does not refuse the real display: windows open on it                                                                    |
| `ORD_E2E_GPU`                  | `npm run test:e2e`                           | `1` (WSL only) draws the tests' WebGL on the Windows GPU through Mesa's d3d12 driver instead of SwiftShader; falls back, with a message, when `/dev/dxg` or the driver is missing |
| `ORD_E2E_GPU_ADAPTER`          | `npm run test:e2e`                           | Part of the name of the GPU `ORD_E2E_GPU` uses (default `NVIDIA`)                                                                                                                 |
| `ORD_E2E_ALLOW_FOCUS`          | `npm run test:e2e`                           | `1` (Windows only) lets the pointer-lock check focus the test window, which brings it in front of whoever is at the machine                                                       |
| `ORD_E2E_NO_ZSCALE`            | `npm run test:e2e`                           | `1` runs the HDR conversion test on an ffmpeg without tone mapping, as on a computer whose ffmpeg lacks `zscale`                                                                  |
| `ORD_FRAME_BASELINE`           | `npm run test:e2e`                           | `record` or `compare`: draws frames of default projects and stores or checks their hashes (`default-frames.e2e.ts`; without it that suite is skipped)                             |
| `ORD_FRAME_CASES`              | `npm run test:e2e`                           | Comma-separated ids of the frame baseline cases to run (default: all)                                                                                                             |
| `ORD_FRAME_OVERWRITE`          | `npm run test:e2e`                           | `1` lets `record` replace a case that already has a baseline                                                                                                                      |
| `ORD_FRAME_ALLOW`              | `npm run test:e2e`                           | `baseline` lets frames inside the spans recorded with the baseline differ                                                                                                         |
| `ORD_FRAME_ALLOW_FILE`         | `npm run test:e2e`                           | A JSON file of more spans whose frames may differ                                                                                                                                 |
| `ORD_FRAME_SHORTER`            | `npm run test:e2e`                           | `<case>:<frames>` pairs, comma-separated: a video may have this many frames fewer than its baseline                                                                               |
| `ORD_FRAME_MIXPLAN`            | `npm run test:e2e`                           | `strict` also compares the song and the fades of the mix plan                                                                                                                     |
| `ORD_FRAME_PICTURES`           | `npm run test:e2e`                           | Frame numbers, comma-separated, whose pictures are kept when their stretch differs                                                                                                |
| `ORD_EXPORT_FRAMES_DIR`        | `npm run test:e2e`                           | Folder the export tests write their sample frames to (default: under `test-results/e2e`)                                                                                          |
| `ORD_LOCAL_DATA`               | `npm test`                                   | Folder with the real-world test data (default: `local` next to the repository folder)                                                                                             |
| `ORD_REQUIRE_LOCAL_DATA`       | `npm test`                                   | `1` makes a missing real-data file a failure instead of a skip                                                                                                                    |
| `ORD_REQUIRE_HELPER`           | `npm test`                                   | `1` makes a missing helper build a failure instead of a skip                                                                                                                      |
| `ORD_ALLOW_MISSING_HELPER`     | `npm test`                                   | `1` lets the real-data suites that need the helper skip without it under `ORD_REQUIRE_LOCAL_DATA=1`                                                                               |
| `ORD_FFMPEG_PATH`              | `npm test`                                   | The `ffmpeg` the tests that encode or check videos run (default: the one on `PATH`)                                                                                               |
| `ORD_FFPROBE_PATH`             | `npm test`                                   | The `ffprobe` those tests run (default: the one on `PATH`)                                                                                                                        |
| `ORD_REQUIRE_FFMPEG`           | `npm test`, `node scripts/smoke-package.mjs` | `1` makes a missing ffmpeg or ffprobe a failure instead of a skip (also in the packaged-app smoke test)                                                                           |
| `ORD_MODEL_SCHEDULES`          | `npm test`                                   | How many random schedules the model test of the local sources runs (default 300)                                                                                                  |
| `ORD_MODEL_FIRST_SEED`         | `npm test`                                   | The seed of that test's first schedule (default 1), to rerun a failing one                                                                                                        |
| `ORD_UPDATE_NATURAL_GOLDEN`    | `npm test`                                   | `1` rewrites the stored output of Auto's golden-path and digest tests instead of comparing with it                                                                                |
| `ORD_UPDATE_JUDGEMENT_DIGESTS` | `npm test`                                   | `1` rewrites the stored digests of the engine's events on the local replay sets (kept in the local data folder)                                                                   |
| `ORD_AUTO_REAL_STRIDE`         | `npm test`                                   | Auto's real-beatmap check plays every this many beatmaps of the records (default 25; `1` plays them all)                                                                          |
| `ORD_PROPERTY_SEEDS`           | `npm test`                                   | How many random sequences of edits the time line edit tests run (default 40; more for a longer search)                                                                            |
| `ORD_CONVERT_LOG`              | `npm test`                                   | A file the real-data conversion test appends its timings to (default: none)                                                                                                       |
| `ORD_AUDIT_TIMEOUT_MS`         | `npm run audit:deps`                         | Milliseconds to wait for the registry before the audit counts it as out of reach (default 60000)                                                                                  |
| `ORD_REAL_TRASH`               | `npm run test:e2e`                           | `1` makes the Media tab test also delete a file into the system's real trash (always on Windows)                                                                                  |
| `ORD_FINGERPRINT_DIR`          | `npm run test:e2e`                           | Folder the export tests write a fingerprint of every finished export to (drawn pixels, mixed sound), to compare two builds with `scripts/compare-fingerprints.mjs`                |
| `ORD_MEDIA_REPORT`             | `npm run test:e2e`                           | File the media tests append the numbers they measure to (lags, differences, memory), one line each                                                                                |
| `ORD_ELEMENT_SHOTS_DIR`        | `npm run test:e2e`                           | Folder the element clip test also saves its pictures to (default: not saved)                                                                                                      |
| `ORD_CARD_SHOTS_DIR`           | `npm run test:e2e`                           | Folder the card pictures test writes to; the test runs only when it is set                                                                                                        |
| `ORD_TRANSFORM_SHOTS_DIR`      | `npm run test:e2e`                           | Folder the transform test also saves its pictures to (default: not saved)                                                                                                         |
| `ORD_PIE_LABEL`                | `npm run test:e2e`                           | Name of the progress pie picture the HUD test keeps (default `after`), to compare two builds                                                                                      |
| `ORD_SITE_SHOTS`               | `npm run site:shots`                         | Set by that script: makes `site-screenshots.e2e.ts` take the pictures of the manual site                                                                                          |
| `ORD_SMOKE_ARGS`               | `node scripts/smoke-package.mjs`             | Space-separated command-line switches for the packaged app, e.g. `--no-sandbox` on a hosted CI runner                                                                             |
| `ORD_SMOKE_TIMEOUT_MS`         | `node scripts/smoke-package.mjs`             | Milliseconds the whole smoke run may take before it stops the app and fails (default 900000, 15 minutes)                                                                          |
| `VITEST_MAX_WORKERS`           | `npm test`                                   | Most test files run at once (default 4; the suites are CPU-heavy)                                                                                                                 |

The end-to-end tests also read a few variables that the scripts set for
themselves (`ORD_E2E_XVFB_ACTIVE`, `ORD_HELPER_FIXTURES`, `ORD_SCENE_HARNESS`,
`ORD_TEST_COUNT_SERVED`, which makes the app count the bytes `ord://` serves, and
`ORD_SMOKE_IN_XVFB`, which the smoke script sets when it runs itself in a virtual display),
and `ORD_E2E_SHOTS_DIR`: a folder that gets a copy of every screenshot the tests
save (they always save them to `test-results/e2e`). None of them is needed to
run the tests.

## Disclaimer

This is an unofficial fan project. It is not affiliated with or endorsed by osu!
or ppy Pty Ltd.

## License

[MIT](LICENSE). Third-party components are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
