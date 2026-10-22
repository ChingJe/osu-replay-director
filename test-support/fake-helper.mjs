// A stand-in for the .NET helper, for testing the application's helper client without .NET.
// It speaks the helper protocol (newline-delimited JSON on standard input and output) and
// misbehaves on request. Usage: node fake-helper.mjs '<behaviour as JSON>'
//
// Behaviour (all optional):
//   protocol        the protocol version helper.hello reports (default 1)
//   exitAtStart     exit with this code before reading anything
//   silent          never answer anything
//   stderr          a line to write to standard error at start
//   delayMs         { [method]: milliseconds } before answering
//   errors          { [method]: { code, message, data, times } } to answer with (only the
//                   first `times` requests of that method when `times` is given)
//   crashOn         a method on whose arrival the process exits with code 3
//   garbageOn       a method answered with a line that is not JSON
//   hangOn          a method never answered (until cancelled)
//   progress        number of progress notifications sent before answering lazer.readIndex
//   ignoreShutdown  answer helper.shutdown but keep running
//   answerAfterExit a method whose answer is written by a short-lived child process after
//                   this process has exited (the output pipe stays open until then)
//   record          a file each received message is appended to (one JSON per line, with
//                   the fake's `pid` added)
//   indexFile       a lazer index that lazer.readIndex copies to its `outPath` (as the real
//                   helper writes one), so tests can serve made-up lazer libraries
//   answers         { [method]: result } to answer other methods with (the result as given,
//                   with the request's params added as `echo`)
import { spawn } from 'node:child_process';
import { appendFileSync, copyFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const behaviour = JSON.parse(process.argv[2] ?? '{}');
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

if (behaviour.stderr) process.stderr.write(`${behaviour.stderr}\n`);
if (behaviour.exitAtStart !== undefined) process.exit(behaviour.exitAtStart);

/** Requests not answered yet, by id: their cancel function. */
const waiting = new Map();
/** Requests seen so far, by method. */
const seen = new Map();

function answer(request) {
  const { id, method, params } = request;
  if (behaviour.crashOn === method) process.exit(3);
  if (behaviour.garbageOn === method) {
    process.stdout.write('this is not JSON\n');
    return;
  }
  if (behaviour.answerAfterExit === method) {
    const line = JSON.stringify({ id, result: { late: true } });
    // Detached: on Windows, Node puts the processes it starts in a job object that ends them
    // when the starting process exits, so an attached child would die with this one and
    // never write the answer.
    spawn(
      process.execPath,
      ['-e', `setTimeout(() => process.stdout.write(${JSON.stringify(`${line}\n`)}), 300)`],
      { stdio: ['ignore', 'inherit', 'inherit'], detached: true, windowsHide: true },
    );
    process.exit(0);
  }
  const count = (seen.get(method) ?? 0) + 1;
  seen.set(method, count);
  const error = behaviour.errors?.[method];
  if (error && (error.times === undefined || count <= error.times)) {
    const { times: _times, ...body } = error;
    send({ id, error: body });
    return;
  }
  switch (method) {
    case 'helper.hello':
      send({
        id,
        result: {
          protocol: behaviour.protocol ?? 1,
          helperVersion: 'fake',
          realmVersion: 'none',
          runtime: `node ${process.version}`,
          methods: ['helper.hello', 'helper.configure', 'lazer.readIndex', 'helper.shutdown'],
        },
      });
      return;
    case 'helper.configure':
      send({ id, result: {} });
      return;
    case 'lazer.readIndex':
      for (let done = 1; done <= (behaviour.progress ?? 0); done++) {
        send({
          method: 'progress',
          params: { requestId: id, done, total: behaviour.progress, phase: 'beatmapSets' },
        });
      }
      if (behaviour.indexFile) copyFileSync(behaviour.indexFile, params.outPath);
      send({
        id,
        result: {
          counts: { beatmapSets: 1, beatmaps: 2, skins: 0, scores: 0, files: 3 },
          schema: { classes: {}, unknownProperties: [] },
          upgradedFormat: false,
          elapsedMs: 1,
          echo: params,
        },
      });
      return;
    case 'helper.shutdown':
      send({ id, result: {} });
      if (!behaviour.ignoreShutdown) process.exit(0);
      return;
    default:
      if (behaviour.answers?.[method] !== undefined) {
        send({ id, result: { ...behaviour.answers[method], echo: params } });
        return;
      }
      send({ id, error: { code: 'BAD_REQUEST', message: `Unknown method: ${method}` } });
  }
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on('line', (line) => {
  const message = JSON.parse(line);
  if (behaviour.record) {
    appendFileSync(behaviour.record, `${JSON.stringify({ ...message, pid: process.pid })}\n`);
  }
  if (behaviour.silent) return;
  if (message.method === '$/cancel') {
    waiting.get(message.params.id)?.();
    return;
  }
  if (behaviour.hangOn === message.method) {
    waiting.set(message.id, () => {
      waiting.delete(message.id);
      send({ id: message.id, error: { code: 'CANCELLED', message: 'cancelled' } });
    });
    return;
  }
  const delay = behaviour.delayMs?.[message.method] ?? 0;
  if (delay > 0) setTimeout(() => answer(message), delay);
  else answer(message);
});
// Like the real helper, the end of the input ends the process.
lines.on('close', () => process.exit(0));
