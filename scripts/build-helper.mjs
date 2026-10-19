// Builds the .NET helper (helpers/ord-helper): a self-contained folder per platform in
// helpers/ord-helper/dist/<rid>, which includes the .NET runtime, so running it needs no .NET.
//
// Usage: node scripts/build-helper.mjs [--rid <rid>] [--require]
//   --rid      build for another platform (e.g. win-x64 from Linux); default: this machine's
//   --require  fail when no .NET SDK is found (by default the build is skipped with a warning,
//              so that working on the rest of the application needs no .NET)
import { parseArgs } from 'node:util';
import {
  dotnetCandidates,
  findDotnet,
  helperExecutable,
  hostRid,
  publishHelper,
} from './dotnet.mjs';

const { values } = parseArgs({
  options: {
    rid: { type: 'string' },
    require: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});
if (values.help) {
  console.log('Usage: node scripts/build-helper.mjs [--rid <rid>] [--require]');
  process.exit(0);
}

const found = findDotnet();
if (found === null) {
  const looked = [...new Set(dotnetCandidates())].map((candidate) => `\n  ${candidate}`).join('');
  const message =
    'No .NET SDK 10 or newer found: the helper is not built, so osu!lazer folders cannot be ' +
    `read. Install the .NET SDK to build it. Looked for dotnet at:${looked}`;
  if (values.require) {
    console.error(message);
    process.exit(1);
  }
  console.warn(`Warning: ${message}`);
  process.exit(0);
}

const rid = values.rid ?? hostRid();
console.log(`Building the helper for ${rid} with .NET SDK ${found.sdk} (${found.dotnet})`);
const code = await publishHelper(found.dotnet, rid, found.sdk);
if (code !== 0) process.exit(code);
console.log(`Built ${helperExecutable(rid)}`);
