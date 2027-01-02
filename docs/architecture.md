# Architecture

How the packages and folders of the repository depend on each other. `npm run lint` checks these
rules, so a change that breaks one fails; the checks are listed in the
[development notes](development.md#code-checks).

## Packages

"ord" stands for osu-replay-director: it is the prefix of the `@ord/*` packages, the `ord://`
address scheme, `.ordproject` files, `OrdError` and the `ORD_*` environment variables.

Packages may depend on each other only in this direction:

- `server` uses `core`.
- `desktop` uses `core` and `server`, and `builtin-skin` in a test that checks it serves the
  generated skins.
- `web` uses `core` only and reaches the main process through `window.ord`.
- `builtin-skin` imports no other package.

`core` and the renderer code in `packages/web/src` do not import Node.js modules. The renderer runs
sandboxed and talks to the main process only through `window.ord` (see `OrdBridge` in
`packages/core/src/api.ts`). Library and skin files are read with `fetch()` from `ord://` URLs,
served by the main process.

## Inside `core`

Inside `core` the folders are layered the same way (`packages/core/folder-tiers.json`, checked by
the same script; here the modules at the top of `src` are part of the tiers), lowest first, and the
lint keeps each tier from importing the ones above it. The first tier
is the leaf modules (`types.ts`, `mods.ts`, `math.ts`, `text.ts`, `file-names.ts`, `safe-names.ts`,
`archive-entries.ts`, `scene-kinds.ts`, `field-checks.ts`, `newer-version.ts`, `text-template.ts`, `text-status.ts`, `play-tokens.ts`, `asset-refs.ts`,
`asset-magic.ts`, `star-colors.ts`, `skin-name-length.ts`, `same-data.ts`, `country-codes.ts`,
`song-offset.ts`), the file readers `images/`, `sound/` and `media/`, and
`beatmap/`, `skin/` and `storyboard/`. Then come `objects/`, `rules/`, `game/` and `replay/`, and `auto/`, `hud/`
and `assist/` on top of them. `theme/` (the component theme) and `styles/` (element types, the
style registry, option schemas and the reference frame that boxes are placed in) are design data:
they import only the leaf modules (and `theme/`, for `styles/`), never the game layers. The tiers
that build on all of those hold one or two folders each, lowest first, so that no two import each
other: `library/` (library ids and `ord://` URLs), `osu-api/` (profile picture URLs and score
links) and `grades.ts` and `grade-colors.ts`; `scores/` (the rows of a list of scores a clip
changed: the rule a leaderboard's rows and a card's best scores share); `widgets/`; `scenes/`;
`thumbnail/`; `style-packs/`; `edit/` (the time line); `stored-looks/` (completing a stored look with the options its style
gained since); `export/` and `usable-encoders.ts`; and
`project-format/` (upgrading what an earlier version stored: projects, layout presets). Above
them come `layout-presets/`, `style-folders/` (a folder of styles as a layout preset, and the
files a folder holds) and the IPC contract (`api*.ts`: types, constants, channel lists and
their guards), which name each other's types, and `project/` (ids, metadata, versions and the
`.ordproject` archive, which packs layout presets) on top. `index.ts` is the package entry and
nothing imports it. The tiers below the contract may still import the contract, although the
contract names the types of layout presets.

Core's `library/` (library ids and `ord://` URLs) and server's `library/` (the composition of the
model, the importer and the installations) are different things that share a name.

`style-packs/` holds the style pack format (the manifest, its expression language, the validator,
the evaluator) and the built-in packs. It builds on `styles/`. Every built-in info element, scene
card and thumbnail is such a pack. Only the skin's own looks, the playfield, the countdown and the
video are drawn natively by the renderer. In the code a "widget" (`widgets/`) is one of the data
feeds the info elements' packs read (pp, stars, strain, leaderboard, player info...), not something
that draws.

## Inside `server`

Inside `server` the folders are layered the same way (`packages/server/folder-tiers.json`), lowest
first: `fs/` (atomic writes, file locks, hashing, zip and JSON guards), `logging/` (the
application's log file) and `net/` (the limits of an HTTP exchange); then `model/` (how the library
stores beatmap sets, skins and replays), `assets/` (the media files a user adds), `helper/`,
`ffmpeg/`, `media/` (the inspection of media files in a worker thread) and `settings/` (the
settings store and the check for a newer version); then `import/`, `installs/` (the local osu!
installations), `osu-api/` and `style-packs/` (the installed style packs); then `library/`, which
composes the model, the importer and the installations; and on top the services `performance/`,
`export/` (the queue, and what the system shows of it outside the window: `queue-attention.ts`),
`layout-presets/`, `projects/` and `style-folders/` (checking and packing a folder of styles).

The modules at the top of `packages/server/src` (`data-dir.ts`, `errors.ts`, `ord-url.ts`, ...)
import no folder. `app-services.ts` and `index.ts` bring them together.

## Inside `desktop`

`desktop` is the Electron shell, and the only package that imports `electron`. It holds no
application logic: the services (library, helper, pp, osu! API, export queue) are built by the
server's `createAppServices`, and `main.ts` wires them to Electron.

Inside `desktop` the folders are layered the same way (`packages/desktop/folder-tiers.json`),
lowest first: `app/` (the log file, the menu, the paths and URLs of the application, the
developer tools, the keychain, the `ord://` protocol and the update feed), `files/` (the folders
and files the user picks or the application writes, the default video folder, the trash and
opening a folder), `validate/` (the shapes of the IPC requests) and `windows/` (what each window
may call, the render window and its keeper, the taskbar button, and closing and quitting); then `ipc/` (the
dispatcher and the frame channel); then `handlers/` (what each channel does, and
`build-services.ts`, which builds the services and the handlers over them) and `cli/` (the
command line). The modules at the top of `packages/desktop/src` (`bridge.ts`, `shared.ts`) import
no folder; `main.ts` and `preload.ts` bring them together.

- The main process (`main.ts`) creates the windows, registers the `ord://` protocol
  (`app/protocol.ts`) and answers the renderer's `window.ord.invoke` calls. `preload.ts` runs in
  the sandboxed preload context and exposes `window.ord`. Every window loads it before its page, so
  it takes what it needs of `core` from the small entry `@ord/core/bridge`.
- The main window is made and shown as soon as Electron is ready, with the loading page that
  `packages/web/index.html` starts with, while the services are still being built (the command
  line builds them first, as there is no window). What needs the services waits at a gate for a
  limited time: the page's IPC calls (`ipc/startup-dispatch.ts`) and its `ord://` requests
  (`app/early-protocol.ts`, which serves the page's own files at once). A start that does not
  end in ten minutes, or fails, is logged and shown in a message box (`app/start-failure.ts`). The colour of the window
  and of the loading page is the one the last run's theme had (`files/boot-background.ts`).
- A call goes through `ipc/dispatcher.ts`, which refuses a channel that is not in the contract
  (`core/src/api*.ts`) and any request that does not have exactly the expected shape. The shapes
  are the `validate/validate-*.ts` files, one per group of channels, built from the small checks in
  `validate/request-shapes.ts`. Only then does `handlers/handlers.ts` (with the other files of
  `handlers/` for the larger groups) run, with everything it needs from Electron or the library
  passed in through a context, so that it can be tested without either.
- There are two kinds of window. The main window loads the interface (`index.html`). The render
  window (`windows/render-window.ts`) is hidden, loads the export page without any interface and
  renders exports; the command line (`cli/cli.ts`) uses it to export with no window shown.
  `windows/window-access.ts` says which channels each window may call, so the hidden one can call
  only what exports need.

## Inside `web`

Inside `web` the folders are layered too, lowest first, and a folder may import only the ones before
it (types included): the building blocks (`render/`, `audio/`, `skin/`, `library/`, `keys/`,
`geometry/`, `fonts/`); `prefs/`; `assets/`, `playback/` and `scenes/`; `project/` (what a project
is and how it is stored and edited); `layout-presets/`; `export/` and `style-preview/` (the page that draws a folder of styles for the command line); then the interface: `ui/`, then
`help/`, `layout-presets-ui/` and `export-ui/`, then `thumbnail/`, then the screens `studio/`,
`settings/`, `shell/` and `play/`, then `tutorial/` (the steps shown over the screens in a practice).

**Watched style folders.** A person (or a program) edits a folder of styles while the studio is
open. The main process reads the folder and keeps every usable version of it as a draft, an
ordinary style pack with a content hash in its id; the page never sees a path. The page's side
is `project/style-links.ts`, which follows the states the main process sends (each whole, with a
`revision`, sent again every few seconds, so a lost, repeated or late one changes nothing) and
draws the open project in the version each folder shows: every clip, card, new-card look and
thumbnail drawn in an earlier version of a folder's style is drawn in that one, and what the
person set stays (`carryOptions`). That is `StudioState.rewrite`, which replaces the project in
every state of the history, so it is no step of the undo history: Ctrl+Z takes back the person's
own edits. Drafts are known to the page as packs (`render/pack/installed-packs.ts`), so previews,
thumbnails, exports and layout presets draw and carry them like any installed pack; the file of
a project never holds more than a style id and option values.

A folder of a whole look (a `layout.json` and a folder of styles) is followed the same way, and
its values are merged too (`edit/look-follow.ts`, with `project/look-plan.ts` and
`project/style-link-apply.ts` on the page's side). The styles of the folder's family are drawn in
the version shown on any track; the values of `layout.json` (options, theme, place and size) are
merged three ways only into the clips the layout has a place for (the playfield clips too, in a
vertical look): against the version applied
last (kept by the main process for each folder and project, and told by the page with
`styleFolders.applied`), an item the person left as that version gave it takes the new value, and
one they changed stays theirs and is listed as modified. Each state of the history is merged on
its own, so a new version is no step of it, and a clip merged once is not merged again for the
other steps that share it. The person's own steps on a look (`layout-presets/look-put-in.ts`,
`layout-presets/look-steps.ts`) are steps of the history and refuse a locked track. A look is put
only in a project of its own shape (`lookMisfit`): a version saved for the other one is not taken.

**Vertical versions.** The project of a play holds versions of either shape, horizontal or
vertical (`EditTimeline.shape`). The header's `16:9 | 9:16` (`studio/versions/shape-switch.ts`)
opens the version of the other shape edited last, and makes one when there is none. A vertical
version is made from the horizontal one (`studio/versions/vertical-start.ts`). Core first turns the
time line for the vertical frame (`edit/vertical-timeline.ts`, with `vertical-transform.ts`,
`vertical-crop.ts` and `vertical-frame.ts`): each clip has its place in a picture 0.5625 times as
large in the middle, and what filled the horizontal frame (the beatmap's picture, storyboard and
video, and the failure effect) fills the vertical one. The elements the vertical look does not take
are left out, but for the texts, pictures and videos a user added (`edit/vertical-carried.ts`), and the look of the layout preset chosen for vertical
videos, or else of the horizontal version, is laid on what is left.

**The website's data of a play.** What draws, writes or exports a play asks the osu!
website through the play's `PlayWebsite` (`playback/play-website.ts`). It asks each question once, until
it is asked to update or the answer is no longer current, and keeps the answer with its date, so
whoever asks again gets the same one; an answer older than the settings allow is still used, marked
expired. A project can keep the answers it was made with
(`StudioProject.website`, of the shape `KeptWebsite` in `core/src/export/kept-website.ts`, with the
pictures by the SHA-256 of their bytes). What it keeps comes before the website, which is not asked
for any of it. An export has one of its own (`PlayWebsite.forJob`),
which starts with the answers that are current and with the kept data, so a later change of the
project is not the export's.

The tiers are listed in `packages/web/folder-tiers.json`, and `npm run lint:layers` fails for a
folder that is in none. The modules at the top of `packages/web/src` (`ipc.ts`, `dom.ts`,
`messages.ts`, ...) are shared by every folder and import none.

Inside the two biggest screens the files are grouped by area, and the style sheets lie next to the
code they style (`main.ts` imports them in a fixed order, because the order of the style sheets
changes the look). `studio/` has `control/` (what the studio does with the keys, the playhead and
the preview), `transport/` (the controls under the monitor), `workspace/` (the sizes of the panels
and the two workspaces), `layout-presets/` (the Layouts tab), `library/` (the library panel beside the monitor, with its tabs), `media-library/` (the separate Media library window), `style/` (the style picker, installing packs, and the rows, menu and dialog of watched style folders), and the folders of the parts it
shows (`monitor/`, `timeline/`, `panel/`, `mixer/`, `preview/`, `media/`,
`drop/`, `versions/`). `shell/` has `screen/` (the library screen's state, keys, top bar and
filters), `lists/` (the beatmap and replay lists), `detail/` (the detail panel and its tabs),
`projects/` (the Projects tab and the dialogs about saving and exporting), `online/` (what needs
the osu! API) and `import/` (what an import asks about videos). These folders are not layered.

Everything up to `export/` also runs in the hidden render window, without any interface. That
window loads a page of its own (`packages/web/export.html`, entry `src/export-main.ts`) instead of
the main window's (`index.html`, entry `src/main.ts`). The lint checks only direct imports. The
build checks the rest: it fails when the export page bundles any module of the interface folders
(`play/`, `shell/`, `settings/`, `studio/`, `thumbnail/`, `ui/`, `export-ui/`,
`layout-presets-ui/` or `help/`), however indirectly. Type-only imports, which leave nothing in the
build, are fine there.

## Support folders

These hold no product code, and no package imports them.

- `test-support/` holds what the tests of more than one package share: builders of beatmap, replay
  and archive files, fake services, readers of the local real-data folder, the setup of Vitest and
  the parts of the end-to-end runs that scripts or other packages' tests use too (the choice of
  the display and the worker lanes). It may import any package. A helper that only one package's tests
  use belongs in that package's `test/` folder instead. Its type checking belongs to the root
  `tsconfig.json` (see [development.md](development.md#type-checking)).
- `e2e/` holds the Playwright tests that drive the built Electron app, and the helpers only they
  use (including the Vitest setup of an end-to-end run and the start of Electron). A test goes
  through the app's windows and `window.ord`, not through the packages' internals, except to build
  input data or to read an expected value.
- `scripts/` holds development and release tooling. Scripts are Node (`.mjs`), not shell, and build
  paths with `path`, so that they run on Windows and Linux. They may import a package's source for
  a constant or a helper, but nothing in `packages/` imports a script. The unit tests of the
  scripts are in `scripts/test/` (Vitest runs them with the packages' tests); a script that a
  test imports has a hand-written `.d.mts` next to it, as the tests are TypeScript.

Tests may import a package's source files by relative path (for example `web`'s tests use some
`core` internals that its entry does not export, to build fixtures). A package's entry point
exports what the other packages' production code uses; an export that only other packages' tests
use is tagged `@internal`, which knip's production check accepts. Production code never imports
from `test-support`, `e2e` or `scripts`.

## Lint configuration

Biome does not check the layers. `npm run lint:layers` (`scripts/check-folder-layers.mjs`) reads
every `import`, `export ... from`, `import type` and dynamic `import()` in `packages/` and fails,
naming the file and the line, for an import of a higher tier, of a package, module or Node.js
module that the package may not use (`packages/import-bans.json`), or a folder that is in no tier.
The imports are read with a parser, so an import behind a regular expression or inside a template
literal is found; a file that cannot be parsed fails the check, and an `import()` whose specifier
is computed cannot be checked and is counted in the output. A relative import that names no file
fails too. An entry of a package (`index.ts`, `main.ts`) is imported by nothing in `src`, and an
`allowedAbove` entry of a table that no file uses fails.

- A new folder: add it to a tier of its package's `folder-tiers.json`, and name it in the
  paragraph of that package above. A web folder of the interface goes in a tier marked
  `"interface": true` (the render window's build checks that its page bundles none of them).
- A new top-level module of `core/src`: list it in `files` of the lowest tier that holds
  everything it imports (usually the first, the leaf modules), or in `entries` if it brings
  everything together and nothing imports it.
- A new package: add its entry to `packages/import-bans.json` (an empty one if it may import
  anything), and a `folder-tiers.json` if its `src` has folders.

A file that has to stay over the size limit for now is listed in `file-size.config.json` with the
reason.
