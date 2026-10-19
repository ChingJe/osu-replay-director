// Tests the .NET helper (helpers/ord-helper): builds it for this machine (the application's
// tests use that build), then runs its own tests, which also save the synthetic lazer database
// the application's tests read (helpers/ord-helper/dist/fixtures).
//
// Without a .NET SDK the tests are skipped with a message, unless ORD_REQUIRE_HELPER=1 (or
// --require) is set; then they fail.
//
// Usage: node scripts/test-helper.mjs [--require] [--publish-tests <rid>]
//   --publish-tests  instead of running the tests, publish them as a self-contained program
//                    for <rid> into helpers/ord-helper/dist/tests-<rid> (to run them on a
//                    machine without the .NET SDK, e.g. win-x64 from Linux)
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
    'publish-tests': { type: 'string' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});
if (values.help) {
  console.log('Usage: node scripts/test-helper.mjs [--require] [--publish-tests <rid>]');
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
const code = await runDotnet(
  found.dotnet,
  ['test', '--solution', 'OrdHelper.sln', '-c', 'Release'],
  { ORD_HELPER_FIXTURES: helperFixtures },
);
process.exit(code);
