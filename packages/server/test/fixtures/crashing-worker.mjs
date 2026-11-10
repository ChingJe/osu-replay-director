// A worker that ends with an error when it is asked anything.
import { parentPort } from 'node:worker_threads';

parentPort.on('message', () => {
  throw new Error('boom');
});
