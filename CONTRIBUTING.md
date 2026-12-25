# Contributing

## Open an issue first

Open an issue and wait until the maintainer agrees to the change before you start a pull request.
A pull request without an agreed issue may be closed without review, however good the code is. The
rule saves you work that does not fit the direction of the project.

## Building and checking

You need [Node.js](https://nodejs.org/) 24 or later and, for the star ratings, pp and the
osu!lazer reader, the [.NET SDK](https://dotnet.microsoft.com/download) 10 or later (see
[docs/development.md](docs/development.md)).

```sh
npm ci                # install the dependencies
npm run test:helper   # build the .NET helper; run it before `npm test` on a fresh checkout
npm run dev           # run the app with hot reload
npm run check         # typecheck, lint, site build, helper tests and unit tests
```

Without the .NET SDK the helper is not built and the suites that need it skip; suites that need
real beatmaps or replays skip as well when those files are not on your computer. That is normal
(see [docs/development.md](docs/development.md#first-steps-on-a-fresh-checkout)). `npm run dev`
and the first `npm run test:e2e` download Electron, so they need a network connection once; on
Linux they may also need the `chrome-sandbox` setup described there.

`npm run check` must pass before you open a pull request. While you work, `npm run check:quick`
leaves out the slowest tests and those that need real data (see
[docs/development.md](docs/development.md#which-tests-run-when)).

A pull request also runs a dependency audit (a known high or critical vulnerability in the
dependencies fails it, whatever the pull request changes; a pull request that updates the
dependency passes it; see [docs/development.md](docs/development.md#code-checks)).

A pull request also runs the unit tests it adds or changes up to 20 times in CI, so a test must not
depend on timing: wait for the thing itself with `until`, or use `quietFor` for a time in which
nothing may happen (see [docs/development.md](docs/development.md#repeated-tests)).

The end-to-end tests drive the real app (`npm run test:e2e`). They take long, so run the ones that
cover what you changed, for example `npm run test:e2e -- e2e/settings.e2e.ts`.

- On Linux they run in a virtual X display (`xvfb-run`, from the `xvfb` package) when no display is
  available, or whenever `ORD_E2E_XVFB=1` is set, and always under WSL.
- The app they start has its audio muted.
- Tests that need real beatmaps, skins or replays skip themselves when those files are not on your
  computer.

## Versions and releases

[docs/releasing.md](docs/releasing.md) describes what the version numbers mean and how a release is
made.

## Rules for the code

- Code, comments, documentation and commit messages are in English. By default write no
  comments. A comment is kept only for an osu! rule (with its source), an odd behaviour of an
  external program or system (with its source), a place that breaks if changed or looks like a
  mistake (one or two sentences on why), or a unit, range or meaning of null that names and types
  cannot say (rename or retype first when you can). A module header is at most two lines, and
  none when the file name says it; any other comment is at most three, or six with a link to its
  source. Do not explain why a shortcut in our own code is acceptable:
  fix it, or raise it as a problem of its own. `npm run lint` checks the obvious cases.
- Pull request titles follow [Conventional Commits](https://www.conventionalcommits.org/):
  `<type>(<scope>): <subject>`, for example `fix(web): keep the volume after a restart`. Types:
  `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `chore`, `style`, `revert`. Scopes:
  `core`, `server`, `desktop`, `web`, `builtin-skin`, `scripts`, `test-support`, `e2e`, `deps`,
  `repo`. The subject starts in lower case, is an imperative sentence and has no full stop. The
  title becomes the commit message when the pull request is squash-merged, so a check on the pull
  request enforces this format.
- Do not add third-party beatmaps, skins, replays, audio or images to the repository, nor any
  data that points to a specific player (names, score ids). Tests that need real files read them
  from a folder on your computer and skip when it is missing.
- Keep a change to one concern, with tests for what it changes.

## Pull requests

Pull requests are squash-merged, so the title and description become the commit message.

AI-assisted contributions are welcome. Whatever tools you use, you are
responsible for what you submit: make sure it does what the pull request
says, that `npm run check` passes, and that you can answer questions
about the change.

By contributing you agree that your contribution is released under the [MIT License](LICENSE) of
the project.
