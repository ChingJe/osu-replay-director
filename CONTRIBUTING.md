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
npm ci            # install the dependencies
npm run dev       # run the app with hot reload
npm run check     # typecheck, lint, site build, helper tests and unit tests
```

`npm run check` must pass before you open a pull request.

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

- Code, comments, documentation and commit messages are in English. A comment should make sense
  on its own and say why, not repeat what the code does.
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
