# Versions and releases

## Version numbers

A version is `major.minor.patch`, for example `0.2.1`. The tag of a release is `v` and the
version (`v0.2.1`), and it must match the version in `packages/desktop/package.json`: the release
workflow refuses a tag that does not.

There are no pre-releases (`-rc`, `-beta`). A release is first built as a draft and checked by
hand before it is published, so a separate pre-release stage would add nothing. (The application's
update check ignores pre-releases and the release workflow marks a tag with a hyphen as one; both
stay as safeguards.)

### Before 1.0 (0.x)

The major number stays 0.

- **Patch** (`0.1.0` to `0.1.1`): bug fixes, small features and small improvements, with nothing
  incompatible. Every `0.1.x` opens the files of the others.
- **Minor** (`0.1.x` to `0.2.0`): a large feature, or any incompatible change. The release notes say
  which.

### What counts as incompatible

1. **File formats**: projects, layout presets, style packs and settings. A new version cannot read
   old files, or an old version cannot read the files the new one saves.
2. **The style pack schema**, which third-party style packs depend on.

Either of these is at least a minor version bump.

Before 1.0, the same input giving a different video is not one of them. A patch can change the
judgement rules, fix the pp calculation, follow an official osu! pp rework or improve a built-in
look; the release notes then say "re-exported videos may differ".

### 1.0.0

Version 1.0.0 is released when the file formats and the style pack schema are stable. From then
on 1.x versions read the files of older 1.x versions, and an incompatible change means 2.0.

### File format versions

Projects, layout presets and style packs each carry a format version of their own. These numbers
are separate from the application's version. When one of them goes up, the application's version
goes up by at least a minor version.

## How a release is made

1. Bump the version in the package files (`package.json` and `packages/*/package.json`, with
   `npm install` updating `package-lock.json`), in the helper's project file
   (`helpers/ord-helper/src/OrdHelper/OrdHelper.csproj`) and in the helper's handshake test
   (`HostTests.cs`), and merge the change.
2. Push the tag (`git tag v0.2.0 && git push origin v0.2.0`).
3. The `release` workflow (`.github/workflows/release.yml`) then:
   - checks that the tag matches the application's version and that the tag has no published
     release yet, and audits the dependencies (a registry that cannot be reached fails the
     audit);
   - on a Windows runner and a Linux runner, builds the package with `npm run dist`
     (`scripts/dist.mjs`: a `.zip` for Windows x64, a `.tar.gz` for Linux x64, with the
     same names in every version, each holding one folder that has the version in its name, and a
     `SHA256SUMS` file for each), then starts the package once with `scripts/smoke-package.mjs`,
     which imports a made-up beatmap, plays it, opens the studio and exports a short video (this
     is `.github/workflows/package.yml`, a workflow the release calls);
   - creates a draft release with generated notes and uploads the packages to it. It never
     touches a release that is already published.
4. A maintainer checks the draft (and the packages by hand), edits the notes, and publishes it.

### What is checked before a release

The two checks that have stopped a release are not left for the release. The dependency audit
(`.github/workflows/audit.yml`, the job `audit`) runs on every pull request, on every push to `main`
and once a week. The packaging and the smoke test run through the same `package.yml` after every
push to `main` (`.github/workflows/package-main.yml`), without creating a release. When the release
fails on either, the cause is usually something `main` showed earlier (an advisory can also be
new since the last merge); fix it with a pull request and push
the tag again.

To rehearse this in a private copy of the repository, set the repository variable
`RELEASE_IN_PRIVATE` to `true` there. The public repository never sets it.
