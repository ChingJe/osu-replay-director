// Tests the .NET helper (helpers/ord-helper): builds it for this machine (the application's
// tests use that build), then runs its own tests, which also save the synthetic lazer database
// the application's tests read (helpers/ord-helper/dist/fixtures).
//
// Without a .NET SDK the tests are skipped with a message, unless ORD_REQUIRE_HELPER=1 (or
// --require) is set; then they fail.
//
// Usage: node scripts/test-helper.mjs [--require] [--fixtures] [--publish-tests <rid>]
//   --fixtures       build and save the databases the application's tests read, without
//                    running the helper's other tests
//   --publish-tests  instead of running the tests, publish them as a self-contained program
//                    for <rid> into helpers/ord-helper/dist/tests-<rid> (to run them on a
//                    machine without the .NET SDK, e.g. win-x64 from Linux)
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  findDotnet,
  helperDist,
  helperFixtures,
  hostRid,
  publish,
  publishHelper,
  runDotnet,
} from './dotnet.mjs';

const { values } = parseArgs({
  options: {
    require: { type: 'boolean', default: false },
    fixtures: { type: 'boolean', default: false },
    'publish-tests': { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});
if (values.help) {
  console.log(
    'Usage: node scripts/test-helper.mjs [--require] [--fixtures] [--publish-tests <rid>]',
  );
  process.exit(0);
}

const required = values.require || process.env.ORD_REQUIRE_HELPER === '1';
const found = findDotnet();
if (found === null) {
  const message =
    'No .NET SDK 10 or newer found: the helper tests are skipped, and so are the ' +
    "application's tests that need the helper.";
  if (required) {
    console.error(`${message} (ORD_REQUIRE_HELPER=1)`);
    process.exit(1);
  }
  console.warn(`Skipping: ${message} Set ORD_REQUIRE_HELPER=1 to make this a failure.`);
  process.exit(0);
}

const testProject = path.join('tests', 'OrdHelper.Tests', 'OrdHelper.Tests.csproj');
const publishTests = values['publish-tests'];
if (publishTests !== undefined) {
  process.exit(
    await publish(
      found.dotnet,
      testProject,
      publishTests,
      path.join(helperDist, `tests-${publishTests}`),
    ),
  );
}

const built = await publishHelper(found.dotnet, hostRid(), found.sdk);
if (built !== 0) process.exit(built);
// With Microsoft.Testing.Platform, `dotnet test` passes unknown arguments on to the test program,
// which refuses them and exits with code 5 (no tests run): build switches such as
// --disable-build-servers or -nodeReuse:false must not be given here. runDotnet turns the build
// servers off through environment variables instead. The test program is a framework-dependent
// apphost, which finds the runtime through DOTNET_ROOT when .NET is not installed system-wide
// (for example in ~/.dotnet), so DOTNET_ROOT is set to the SDK that runs the tests.
/**
 * DOTNET_ROOT for the test program: the folder of the `dotnet` that runs the tests, when it is a
 * real installation (the executable, followed through links, is named dotnet). A launcher in
 * front of it (snap's /usr/bin/snap, say) is not the root; the root is then taken from where
 * `dotnet --list-sdks` says the SDKs are, and left unset when that fails too.
 */
function dotnetRoot() {
  if (process.env.DOTNET_ROOT) return {};
  const real = realpathSync(found.dotnet);
  if (/^dotnet(\.exe)?$/i.test(path.basename(real))) return { DOTNET_ROOT: path.dirname(real) };
  const sdks = spawnSync(found.dotnet, ['--list-sdks'], { encoding: 'utf8', windowsHide: true });
  const folder = /\[(.+)\]\s*$/m.exec(sdks.stdout ?? '')?.[1];
  return folder ? { DOTNET_ROOT: path.dirname(folder) } : {};
}

// The test program's own switch: only the class that saves the databases.
const only = values.fixtures ? ['--filter-class', 'OrdHelper.Tests.FixtureExport'] : [];
const code = await runDotnet(
  found.dotnet,
  ['test', '--solution', 'OrdHelper.sln', '-c', 'Release', ...only],
  {
    ORD_HELPER_FIXTURES: helperFixtures,
    ...dotnetRoot(),
  },
);
process.exit(code);
