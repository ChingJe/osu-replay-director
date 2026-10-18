// Starts the built app (run `npm run build` first; `npm start` does both).
// Arguments are passed on to Electron, e.g. `npm start -- --enable-unsafe-swiftshader`.
import { desktopDir, electronEnv, electronExecutable, run } from './lib.mjs';

const env = electronEnv();
delete env.ORD_DEV_SERVER_URL;
process.exitCode = await run(electronExecutable(), [...process.argv.slice(2), desktopDir], { env });
