// Writes the practice data to `samples/` for `npm run build` and packaging.
import { SAMPLES_DIR } from './location.ts';
import { ensureSamples } from './samples/output.ts';

const started = performance.now();
if (ensureSamples(SAMPLES_DIR)) {
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`Generated the practice samples (${seconds} s)`);
} else {
  console.log('The practice samples are up to date');
}
