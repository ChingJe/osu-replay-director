# Architecture

How the packages and folders of the repository depend on each other. `npm run lint` checks these
rules, so a change that breaks one fails; the checks are listed in the
[development notes](development.md#code-checks).

## Packages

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

Inside `core` the folders are layered the same way. The first tier is the leaf modules (`types.ts`,
`mods.ts`, `math.ts`, `text.ts`, `file-names.ts`, `safe-names.ts`, `scene-kinds.ts`,
`field-checks.ts`, `text-template.ts`, `asset-refs.ts`, `asset-magic.ts`), the file readers
`images/`, `sound/` and `media/`, and `beatmap/` and `skin/`. Then come `objects/`, `rules/`,
`game/` and `replay/`, and `auto/`, `hud/` and `assist/` on top. The lint keeps each lower layer
from importing the ones above it.

The rest of `core` builds on any of these layers: the IPC contract (`api*.ts`: types, constants,
channel lists and their guards), `grades.ts`, `export/`, `edit/` (the time line), `scenes/`,
`widgets/`, `thumbnail/`, `library/` (library ids and `ord://` URLs), `osu-api/` (profile picture
URLs and score links) and `project/` (ids, metadata, versions and the `.ordproject` archive of a
project). The lint keeps the layers up to `replay/` from importing it.

The video's design data is layered as well. `theme/` (the component theme) comes first, then
`styles/` (element types, the style registry, option schemas and the reference frame that boxes are
placed in), which `export/`, `edit/`, `scenes/`, `widgets/`, `thumbnail/`, `library/` and
`osu-api/` build on. `layout-preset/` (built-in and saved layout presets) builds on those, and only
`project/` (its archive packs layout presets), the IPC contract and the package entry build on
`layout-preset/`.

`style-pack/` holds the style pack format (the manifest, its expression language, the validator,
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
`export/`, `layout-presets/` and `projects/`.

The modules at the top of `packages/server/src` (`data-dir.ts`, `errors.ts`, `ord-url.ts`, ...)
import no folder. `app-services.ts` and `index.ts` bring them together.

## Inside `web`

Inside `web` the folders are layered too, lowest first, and a folder may import only the ones before
it (types included): the building blocks (`render/`, `audio/`, `skin/`, `library/`, `keys/`,
`geometry/`, `fonts/`); `prefs/`; `assets/`, `playback/` and `scenes/`; `project/` (what a project
is and how it is stored and edited); `layout-presets/`; `export/`; then the interface: `ui/`, then
`help/`, `layout-presets-ui/` and `export-ui/`, then `thumbnail/`, then the screens `studio/`,
`settings/`, `shell/` and `play/`.

The tiers are listed in `packages/web/folder-tiers.json`, and `npm run lint:layers` fails for a
folder that is in none. The modules at the top of `packages/web/src` (`ipc.ts`, `dom.ts`,
`messages.ts`, ...) are shared by every folder and import none.

Everything up to `export/` also runs in the hidden render window, without any interface. That
window loads a page of its own (`packages/web/export.html`, entry `src/export-main.ts`) instead of
the main window's (`index.html`, entry `src/main.ts`). The lint checks only direct imports. The
build checks the rest: it fails when the export page bundles any module of the interface folders
(`play/`, `shell/`, `settings/`, `studio/`, `thumbnail/`, `ui/`, `export-ui/`,
`layout-presets-ui/` or `help/`), however indirectly. Type-only imports, which leave nothing in the
build, are fine there.

## Lint configuration

`biome.jsonc` explains these layers in its comments. An override's `noRestrictedImports` replaces
the options of any earlier override that matches the same file instead of adding to them, so each
of these folder rules repeats the list of packages its package must not import.

A file that has to stay over the size limit for now is listed in `file-size.config.json` with the
reason. An export of a package's entry point that only other packages' tests use is tagged
`@internal`, which knip's production check accepts.
