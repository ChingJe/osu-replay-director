import { spawn } from 'node:child_process';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HelperClient, HelperError } from '../src/helper/client.ts';
import type { HelperClientOptions } from '../src/helper/client.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';
import { until } from '../../../test-support/timing.ts';

const FAKE_HELPER = fileURLToPath(
  new URL('../../../test-support/fake-helper.mjs', import.meta.url),
);

/** The behaviours of `test-support/fake-helper.mjs`. */
interface FakeBehaviour {
  answerAfterExit?: string;
  protocol?: number;
  exitAtStart?: number;
  silent?: boolean;
  stderr?: string;
  delayMs?: Record<string, number>;
  errors?: Record<string, { code: string; message: string; data?: unknown }>;
  crashOn?: string;
  garbageOn?: string;
  hangOn?: string;
  progress?: number;
  ignoreShutdown?: boolean;
  record?: string;
  answers?: Record<string, object>;
}

let root: string;
let clients: HelperClient[];
let logs: string[];

beforeEach(async () => {
  root = await makeTempRoot();
  clients = [];
  logs = [];
});

afterEach(async () => {
  // Leave no helper processes behind, whatever the test did.
  await Promise.all(clients.map((client) => client.close()));
  await removeTempRoot(root);
});

function fakeClient(
  behaviour: FakeBehaviour = {},
  options: Partial<HelperClientOptions> = {},
): HelperClient {
  const client = new HelperClient({
    executable: process.execPath,
    args: [FAKE_HELPER, JSON.stringify(behaviour)],
    cacheDir: root,
    log: (message) => logs.push(message),
    ...options,
  });
  clients.push(client);
  return client;
}

const readIndexParams = () => ({
  realmPath: path.join(root, 'snapshot.realm'),
  outPath: path.join(root, 'lazer-index.ndjson'),
});

async function errorOf(promise: Promise<unknown>): Promise<HelperError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(HelperError);
    return error as HelperError;
  }
  throw new Error('expected the promise to fail');
}

interface Recorded {
  id?: number;
  method: string;
  params?: unknown;
  /** The fake helper's process. */
  pid: number;
}

async function recorded(file: string): Promise<Recorded[]> {
  const text = await readFile(file, 'utf8');
  return text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Recorded);
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('HelperClient', () => {
  it('starts the helper, checks its protocol, configures it and sends requests', async () => {
    const record = path.join(root, 'record.ndjson');
    const client = fakeClient({ record, stderr: 'hello from stderr' });
    const result = await client.readLazerIndex(readIndexParams());
    expect(result.counts.beatmaps).toBe(2);
    expect((result as unknown as { echo: unknown }).echo).toEqual(readIndexParams());
    const messages = await recorded(record);
    expect(messages.map((m) => m.method)).toEqual([
      'helper.hello',
      'helper.configure',
      'lazer.readIndex',
    ]);
    expect(messages[0]!.params).toEqual({ protocol: 1 });
    expect(messages[1]!.params).toEqual({ cacheDir: root });
    expect(client.unavailableReason).toBeNull();
    expect(logs).toContain('[helper] hello from stderr');
    expect(logs.some((line) => line.startsWith('Helper fake started'))).toBe(true);
  });

  it('starts one process for concurrent first requests', async () => {
    const record = path.join(root, 'record.ndjson');
    const client = fakeClient({ record });
    await Promise.all([
      client.readLazerIndex(readIndexParams()),
      client.readLazerIndex(readIndexParams()),
    ]);
    const methods = (await recorded(record)).map((m) => m.method);
    expect(methods.filter((m) => m === 'helper.hello')).toHaveLength(1);
  });

  it('passes progress notifications to the request they belong to', async () => {
    const client = fakeClient({ progress: 3 });
    const progress: number[] = [];
    await client.readLazerIndex(readIndexParams(), { onProgress: (p) => progress.push(p.done) });
    expect(progress).toEqual([1, 2, 3]);
  });

  it("passes the helper's errors on with their code and data", async () => {
    const client = fakeClient({
      errors: {
        'lazer.readIndex': {
          code: 'REALM_SCHEMA_UNSUPPORTED',
          message: 'missing things',
          data: { missing: ['Beatmap.StarRating'] },
        },
      },
    });
    const error = await errorOf(client.readLazerIndex(readIndexParams()));
    expect(error.code).toBe('REALM_SCHEMA_UNSUPPORTED');
    expect(error.data).toEqual({ missing: ['Beatmap.StarRating'] });
    // An error answer is not a crash: the helper stays usable.
    expect(client.unavailableReason).toBeNull();
    await expect(client.readLazerIndex(readIndexParams())).rejects.toThrow('missing things');
  });

  it('treats an unknown error code as INTERNAL', async () => {
    const client = fakeClient({
      errors: { 'lazer.readIndex': { code: 'SOMETHING_NEW', message: 'new' } },
    });
    expect((await errorOf(client.readLazerIndex(readIndexParams()))).code).toBe('INTERNAL');
  });

  describe('when the helper cannot be used', () => {
    it('is unavailable without an executable', async () => {
      const client = fakeClient({}, { executable: path.join(root, 'no-such-helper'), args: [] });
      expect((await errorOf(client.readLazerIndex(readIndexParams()))).code).toBe('UNAVAILABLE');
      expect(client.unavailableReason).toBe('missing');
      const none = fakeClient({}, { executable: null });
      await expect(none.start()).rejects.toThrow(HelperError);
      expect(none.unavailableReason).toBe('missing');
    });

    it('is unavailable when the executable cannot run', async () => {
      // A file that exists but is not a program.
      const notAProgram = path.join(root, 'not-a-program');
      await writeFile(notAProgram, 'text');
      const client = fakeClient({}, { executable: notAProgram, args: [] });
      expect((await errorOf(client.start())).code).toBe('UNAVAILABLE');
      expect(client.unavailableReason).toBe('startFailed');
    });

    it('is unavailable when the process ends at start', async () => {
      const client = fakeClient({ exitAtStart: 1 });
      expect((await errorOf(client.start())).code).toBe('UNAVAILABLE');
      expect(client.unavailableReason).toBe('startFailed');
      // It stays off; no new process is started for later requests.
      expect((await errorOf(client.readLazerIndex(readIndexParams()))).code).toBe('UNAVAILABLE');
    });

    it('is unavailable when the handshake gets no answer', async () => {
      const client = fakeClient({ silent: true }, { timeoutMs: 300 });
      expect((await errorOf(client.start())).code).toBe('UNAVAILABLE');
      expect(client.unavailableReason).toBe('startFailed');
    });

    it('is unavailable when the protocol version differs', async () => {
      const client = fakeClient({ protocol: 99 });
      expect((await errorOf(client.start())).code).toBe('UNAVAILABLE');
      expect(client.unavailableReason).toBe('versionMismatch');
      expect(logs.some((line) => line.includes('protocol 99'))).toBe(true);
    });

    it('can be tried again after resetAvailability', async () => {
      const client = fakeClient({ exitAtStart: 1 });
      await expect(client.start()).rejects.toThrow(HelperError);
      client.resetAvailability();
      expect(client.unavailableReason).toBeNull();
      await expect(client.start()).rejects.toThrow(HelperError);
      expect(client.unavailableReason).toBe('startFailed');
    });
  });

  describe('when the helper crashes', () => {
    it('fails the request in flight and restarts for the next one', async () => {
      const record = path.join(root, 'record.ndjson');
      const client = fakeClient({ crashOn: 'lazer.readIndex', record });
      const error = await errorOf(client.readLazerIndex(readIndexParams()));
      expect(error.code).toBe('EXITED');
      expect(client.unavailableReason).toBeNull();
      await expect(client.readLazerIndex(readIndexParams())).rejects.toThrow(HelperError);
      const hellos = (await recorded(record)).filter((m) => m.method === 'helper.hello');
      expect(hellos).toHaveLength(2);
    });

    it('gives up after three restarts within five minutes', async () => {
      let now = 0;
      const client = fakeClient({ crashOn: 'lazer.readIndex' }, { now: () => now });
      for (let crash = 1; crash <= 3; crash++) {
        expect((await errorOf(client.readLazerIndex(readIndexParams()))).code).toBe('EXITED');
        expect(client.unavailableReason).toBeNull();
        now += 60_000;
      }
      expect((await errorOf(client.readLazerIndex(readIndexParams()))).code).toBe('EXITED');
      expect(client.unavailableReason).toBe('crashed');
      expect((await errorOf(client.readLazerIndex(readIndexParams()))).code).toBe('UNAVAILABLE');
    });

    it('forgets crashes older than five minutes', async () => {
      let now = 0;
      const client = fakeClient({ crashOn: 'lazer.readIndex' }, { now: () => now });
      for (let crash = 1; crash <= 6; crash++) {
        await expect(client.readLazerIndex(readIndexParams())).rejects.toThrow(HelperError);
        now += 120_000;
      }
      expect(client.unavailableReason).toBeNull();
    });

    it('sends the requests waiting behind the crashed one to the restarted helper', async () => {
      const record = path.join(root, 'record.ndjson');
      const answers = { 'pp.info': { calculatorVersion: '1' } };
      const client = fakeClient({ crashOn: 'lazer.readIndex', answers, record });
      await client.start();
      const first = client.readLazerIndex(readIndexParams());
      const second = client.ppInfo();
      const third = client.ppInfo();
      expect((await errorOf(first)).code).toBe('EXITED');
      await expect(second).resolves.toMatchObject({ calculatorVersion: '1' });
      await expect(third).resolves.toMatchObject({ calculatorVersion: '1' });
      const messages = await recorded(record);
      const crashed = messages.find((m) => m.method === 'lazer.readIndex')!.pid;
      const infos = messages.filter((m) => m.method === 'pp.info');
      expect(infos).toHaveLength(2);
      expect(infos.every((m) => m.pid !== crashed)).toBe(true);
      expect(messages.filter((m) => m.method === 'helper.hello')).toHaveLength(2);
    });

    it('counts a crash by the request at work, not by those waiting', async () => {
      const client = fakeClient({ crashOn: 'pp.info' }, { maxRestarts: 0 });
      await client.start();
      const first = client.ppInfo();
      const waiting = client.readLazerIndex(readIndexParams(), { inputMayCrash: true });
      expect((await errorOf(first)).code).toBe('EXITED');
      expect(client.unavailableReason).toBe('crashed');
      // It never reached the helper, so it does not fail as crashed.
      expect((await errorOf(waiting)).code).toBe('UNAVAILABLE');
    });

    it('stops a helper that writes something other than messages', async () => {
      const client = fakeClient({ garbageOn: 'lazer.readIndex' });
      expect((await errorOf(client.readLazerIndex(readIndexParams()))).code).toBe('EXITED');
      expect(logs.some((line) => line.includes('invalid message'))).toBe(true);
    });
  });

  describe('when a request takes long', () => {
    it('times out and cancels the request, keeping the helper for the next one', async () => {
      const record = path.join(root, 'record.ndjson');
      const client = fakeClient({ hangOn: 'lazer.readIndex', record });
      await client.start();
      const error = await errorOf(client.readLazerIndex(readIndexParams(), { timeoutMs: 200 }));
      expect(error.code).toBe('TIMEOUT');
      await client.request('pp.info', {}).catch(() => {});
      const messages = await recorded(record);
      expect(messages.filter((m) => m.method === '$/cancel')).toHaveLength(1);
      expect(new Set(messages.map((m) => m.pid)).size).toBe(1);
      expect(alive(messages[0]!.pid)).toBe(true);
      expect(logs.some((line) => line.includes('stopping the helper'))).toBe(false);
    });

    it('stops a helper that does not answer the cancel, and starts a new one', async () => {
      const record = path.join(root, 'record.ndjson');
      const client = fakeClient(
        // An answer far later than any test may take: only stopping the helper ends it.
        { delayMs: { 'lazer.readIndex': 300_000 }, record },
        { cancelGraceMs: 200 },
      );
      await client.start();
      const started = Date.now();
      const error = await errorOf(client.readLazerIndex(readIndexParams(), { timeoutMs: 200 }));
      expect(error.code).toBe('TIMEOUT');
      // Loose on purpose (it takes well under a second): a busy machine must not fail it.
      expect(Date.now() - started).toBeLessThan(30_000);
      expect(client.unavailableReason).toBeNull();
      expect((await recorded(record)).some((m) => m.method === '$/cancel')).toBe(true);
      // The request failed only once the process had ended.
      const first = (await recorded(record))[0]!.pid;
      expect(alive(first)).toBe(false);
      // The next request starts a new process.
      await client.start();
      const hellos = (await recorded(record)).filter((m) => m.method === 'helper.hello');
      expect(hellos).toHaveLength(2);
      expect(hellos[1]!.pid).not.toBe(first);
    });

    it('sends the requests waiting behind a stopped one to the next helper', async () => {
      const record = path.join(root, 'record.ndjson');
      const answers = { 'pp.info': { calculatorVersion: '1' } };
      const client = fakeClient(
        { delayMs: { 'lazer.readIndex': 5_000 }, answers, record },
        { cancelGraceMs: 200 },
      );
      await client.start();
      const first = client.readLazerIndex(readIndexParams(), { timeoutMs: 200 });
      const second = client.ppInfo();
      expect((await errorOf(first)).code).toBe('TIMEOUT');
      await expect(second).resolves.toMatchObject({ calculatorVersion: '1' });
      const messages = await recorded(record);
      const stopped = messages.find((m) => m.method === 'lazer.readIndex')!.pid;
      const infos = messages.filter((m) => m.method === 'pp.info');
      expect(infos).toHaveLength(1);
      expect(infos[0]!.pid).not.toBe(stopped);
    });

    it('sends one request at a time and starts its time when it is sent', async () => {
      const record = path.join(root, 'record.ndjson');
      const answers = { 'pp.info': { calculatorVersion: '1' } };
      const client = fakeClient({ hangOn: 'lazer.readIndex', answers, record });
      await client.start();
      // The time limits run on a fake clock; the pipes to the helper stay real.
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const controller = new AbortController();
        const first = client.readLazerIndex(readIndexParams(), { signal: controller.signal });
        // Waits behind the first request for longer than its own time limit.
        const second = client.ppInfo({ timeoutMs: 300 });
        await vi.advanceTimersByTimeAsync(600);
        const methods = async () => (await recorded(record)).map((m) => m.method);
        expect(await methods()).not.toContain('pp.info');
        controller.abort();
        expect((await errorOf(first)).code).toBe('CANCELLED');
        await expect(second).resolves.toMatchObject({ calculatorVersion: '1' });
        expect((await methods()).slice(2)).toEqual(['lazer.readIndex', '$/cancel', 'pp.info']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('drops a waiting request that is cancelled without telling the helper', async () => {
      const record = path.join(root, 'record.ndjson');
      const client = fakeClient({ hangOn: 'lazer.readIndex', record });
      await client.start();
      const first = client.readLazerIndex(readIndexParams());
      const controller = new AbortController();
      const second = client.request('pp.info', {}, { signal: controller.signal });
      controller.abort();
      expect((await errorOf(second)).code).toBe('CANCELLED');
      await client.close();
      expect((await errorOf(first)).code).toBe('EXITED');
      const methods = (await recorded(record)).map((m) => m.method);
      expect(methods).not.toContain('pp.info');
      expect(methods).not.toContain('$/cancel');
    });

    it('cancels a request: it fails at once and the helper is told', async () => {
      const record = path.join(root, 'record.ndjson');
      const client = fakeClient({ hangOn: 'lazer.readIndex', record });
      await client.start();
      const controller = new AbortController();
      const request = client.readLazerIndex(readIndexParams(), { signal: controller.signal });
      await until(async () => (await recorded(record)).some((m) => m.method === 'lazer.readIndex'));
      controller.abort();
      expect((await errorOf(request)).code).toBe('CANCELLED');
      // The helper keeps working for the next request.
      await expect(client.request('pp.info', {})).rejects.toMatchObject({ code: 'BAD_REQUEST' });
      const cancels = (await recorded(record)).filter((m) => m.method === '$/cancel');
      expect(cancels).toHaveLength(1);
    });

    it('does not send a request whose signal is already aborted', async () => {
      const client = fakeClient();
      const controller = new AbortController();
      controller.abort();
      const error = await errorOf(
        client.readLazerIndex(readIndexParams(), { signal: controller.signal }),
      );
      expect(error.code).toBe('CANCELLED');
    });
  });

  describe('the end of the process', () => {
    it('is only taken once its output is read to the end', async () => {
      // The answer arrives after the process exited (a child of it holds the pipe open), so a
      // client that failed the request on 'exit' rather than 'close' would lose it.
      const client = fakeClient({ answerAfterExit: 'lazer.readIndex' });
      const result = await client.readLazerIndex(readIndexParams());
      expect(result).toEqual({ late: true });
    });

    it('is not an error event of a process that runs', async () => {
      const record = path.join(root, 'record.ndjson');
      let child: ChildProcess | undefined;
      const client = fakeClient(
        { record },
        {
          spawnProcess: ((command: string, args: readonly string[], options: SpawnOptions) => {
            child = spawn(command, args, { ...options, windowsHide: true });
            return child;
          }) as typeof spawn,
        },
      );
      await client.start();
      // What a failed kill reports: the process keeps running.
      child!.emit('error', new Error('kill failed'));
      const result = await client.readLazerIndex(readIndexParams());
      expect(result.counts.beatmaps).toBe(2);
      expect((await recorded(record)).filter((m) => m.method === 'helper.hello')).toHaveLength(1);
      expect(logs.some((line) => line.includes('kill failed'))).toBe(true);
    });
  });

  describe('callbacks', () => {
    it('survive a log callback that throws', async () => {
      const client = fakeClient(
        { stderr: 'noise' },
        {
          log: () => {
            throw new Error('log broke');
          },
        },
      );
      const result = await client.readLazerIndex(readIndexParams());
      expect(result.counts.beatmaps).toBe(2);
    });

    it('survive a progress callback that throws', async () => {
      const client = fakeClient({ progress: 2 });
      const result = await client.readLazerIndex(readIndexParams(), {
        onProgress: () => {
          throw new Error('progress broke');
        },
      });
      expect(result.counts.beatmaps).toBe(2);
      expect(logs.some((line) => line.includes('progress callback failed'))).toBe(true);
    });
  });

  describe('inputMayCrash', () => {
    it('keeps exits during such requests out of the restart limit', async () => {
      const client = fakeClient({ crashOn: 'lazer.readIndex' });
      for (let crash = 0; crash < 6; crash++) {
        const error = await errorOf(
          client.readLazerIndex(readIndexParams(), { inputMayCrash: true }),
        );
        expect(error.code).toBe('EXITED');
      }
      expect(client.unavailableReason).toBeNull();
    });
  });

  describe('close', () => {
    it('stays closed when called while the helper starts', async () => {
      const client = fakeClient({ delayMs: { 'helper.hello': 300 } });
      const starting = client.start();
      await client.close();
      await starting.catch(() => {});
      expect(client.unavailableReason).toBe('closed');
    });

    it('stays closed when the start it waited for fails', async () => {
      const client = fakeClient({ silent: true }, { timeoutMs: 200 });
      const starting = client.start();
      await client.close();
      await starting.catch(() => {});
      expect(client.unavailableReason).toBe('closed');
    });

    it('shuts the helper down and refuses further requests', async () => {
      const record = path.join(root, 'record.ndjson');
      const client = fakeClient({ record });
      await client.start();
      await client.close();
      expect((await recorded(record)).at(-1)?.method).toBe('helper.shutdown');
      expect(client.unavailableReason).toBe('closed');
      expect((await errorOf(client.readLazerIndex(readIndexParams()))).code).toBe('UNAVAILABLE');
      client.resetAvailability();
      expect(client.unavailableReason).toBe('closed');
    });

    it('kills a helper that does not end after shutdown', async () => {
      const client = fakeClient({ ignoreShutdown: true }, { shutdownGraceMs: 200 });
      await client.start();
      const started = Date.now();
      await client.close();
      // Loose on purpose (it takes well under a second): unkilled, it would never end.
      expect(Date.now() - started).toBeLessThan(30_000);
      expect(logs.some((line) => line.includes('killing it'))).toBe(true);
    });

    it('fails the requests still in flight', async () => {
      const client = fakeClient({ hangOn: 'lazer.readIndex' });
      await client.start();
      const request = client.readLazerIndex(readIndexParams());
      await client.close();
      expect((await errorOf(request)).code).toBe('EXITED');
    });

    it('fails the requests waiting as unavailable', async () => {
      const record = path.join(root, 'record.ndjson');
      const client = fakeClient({ hangOn: 'lazer.readIndex', record });
      await client.start();
      const first = client.readLazerIndex(readIndexParams());
      const second = client.ppInfo();
      await client.close();
      expect((await errorOf(first)).code).toBe('EXITED');
      expect((await errorOf(second)).code).toBe('UNAVAILABLE');
      expect((await recorded(record)).map((m) => m.method)).not.toContain('pp.info');
    });

    it('does nothing when the helper never started', async () => {
      const client = fakeClient();
      await client.close();
      expect(client.unavailableReason).toBe('closed');
    });
  });
});

describe('pp methods', () => {
  const beatmap = { path: '/songs/a.osu', mods: [{ acronym: 'DT' }] };

  it('send their requests and pass the answers on', async () => {
    const answers = {
      'pp.info': { calculatorVersion: '1.2.3' },
      'pp.stars': {
        calculatorVersion: '1.2.3',
        results: [{ ok: true, starRating: 5, maxCombo: 9 }],
      },
      'pp.scores': { calculatorVersion: '1.2.3', results: [] },
      'pp.difficulty': { starRating: 5 },
      'pp.play': { finalPp: 100 },
    };
    const client = fakeClient({ answers });
    expect(await client.ppInfo()).toMatchObject({ calculatorVersion: '1.2.3' });
    expect(await client.ppStars({ beatmaps: [beatmap] })).toMatchObject({
      results: [{ ok: true, starRating: 5, maxCombo: 9 }],
      echo: { beatmaps: [beatmap] },
    });
    expect(await client.ppScores({ scores: [] })).toMatchObject({ echo: { scores: [] } });
    expect(await client.ppDifficulty(beatmap)).toMatchObject({ starRating: 5, echo: beatmap });
    expect(await client.ppPlay({ ...beatmap, snapshots: [] })).toMatchObject({
      finalPp: 100,
      echo: { ...beatmap, snapshots: [] },
    });
  });

  it('answer the requests nobody waits for after the others, without interrupting one', async () => {
    const record = path.join(root, 'record.ndjson');
    const answers = {
      'pp.stars': { calculatorVersion: '1', results: [] },
      'pp.difficulty': { starRating: 5 },
    };
    const client = fakeClient({ record, answers, delayMs: { 'pp.stars': 150 } });
    const first = client.ppStars({ beatmaps: [beatmap] }, { background: true });
    await until(async () =>
      (await recorded(record).catch(() => [])).some((m) => m.method === 'pp.stars'),
    );
    // The helper is busy with the first; the next two background requests and two that are not
    // arrive meanwhile, the background ones first.
    const background = [
      client.ppStars({ beatmaps: [beatmap, beatmap] }, { background: true }),
      client.ppStars({ beatmaps: [beatmap, beatmap, beatmap] }, { background: true }),
    ];
    const asked = [
      client.ppDifficulty({ ...beatmap, path: 'a.osu' }),
      client.ppDifficulty({ ...beatmap, path: 'b.osu' }),
    ];
    await Promise.all([first, ...background, ...asked]);
    const sent = (await recorded(record))
      .filter((m) => m.method.startsWith('pp.'))
      .map((m) =>
        m.method === 'pp.difficulty'
          ? `difficulty ${(m.params as { path: string }).path}`
          : `stars ${(m.params as { beatmaps: unknown[] }).beatmaps.length}`,
      );
    expect(sent).toEqual(['stars 1', 'difficulty a.osu', 'difficulty b.osu', 'stars 2', 'stars 3']);
  });

  it('give batches more time the more items they have', async () => {
    const answers = { 'pp.stars': { calculatorVersion: '1', results: [] } };
    const options = { ppBatchTimeoutMs: 1_000, ppItemTimeoutMs: 600, cancelGraceMs: 100 };
    // 1,000 ms plus 600 ms for each of the three items: enough for an answer after 2 s.
    const slow = fakeClient({ answers, delayMs: { 'pp.stars': 2_000 } }, options);
    await expect(slow.ppStars({ beatmaps: [beatmap, beatmap, beatmap] })).resolves.toBeDefined();
    // 1,600 ms for a single item is not.
    expect((await errorOf(slow.ppStars({ beatmaps: [beatmap] }))).code).toBe('TIMEOUT');
  });

  it('give one difficulty or play its own time limit', async () => {
    const answers = { 'pp.difficulty': {}, 'pp.play': {} };
    // `timeoutMs` also limits the handshake, which includes starting a process, so it must not
    // be tight; the delay only has to exceed it to show that the pp calls do not use it.
    const behaviour = { answers, delayMs: { 'pp.difficulty': 1_500, 'pp.play': 1_500 } };
    const client = fakeClient(behaviour, { timeoutMs: 1_000, ppTimeoutMs: 5_000 });
    await expect(client.ppDifficulty(beatmap, { objectCount: 10 })).resolves.toBeDefined();
    await expect(client.ppPlay({ ...beatmap, snapshots: [] })).resolves.toBeDefined();
    const strict = fakeClient(behaviour, {
      ppTimeoutMs: 500,
      ppUnknownSizeTimeoutMs: 500,
      cancelGraceMs: 100,
    });
    expect((await errorOf(strict.ppDifficulty(beatmap))).code).toBe('TIMEOUT');
  });

  it('give a difficulty or play more time the more objects its beatmap has', async () => {
    const answers = { 'pp.difficulty': {}, 'pp.play': {} };
    const behaviour = { answers, delayMs: { 'pp.difficulty': 600, 'pp.play': 600 } };
    const options = { ppTimeoutMs: 200, ppObjectSquaredTimeoutMs: 0.01, cancelGraceMs: 100 };
    // 200 ms plus 0.01 ms for each of 300 × 300: 1,100 ms.
    const client = fakeClient(behaviour, options);
    await expect(client.ppDifficulty(beatmap, { objectCount: 300 })).resolves.toBeDefined();
    await expect(
      client.ppPlay({ ...beatmap, snapshots: [] }, { objectCount: 300 }),
    ).resolves.toBeDefined();
    // 10 objects: 201 ms.
    expect((await errorOf(client.ppDifficulty(beatmap, { objectCount: 10 }))).code).toBe('TIMEOUT');
    // An unknown count gets the large fixed limit (30 min by default).
    await expect(client.ppDifficulty(beatmap)).resolves.toBeDefined();
  });

  it('keep the time limit of a huge beatmap within what timers can wait', async () => {
    const answers = { 'pp.difficulty': {} };
    const client = fakeClient({ answers, delayMs: { 'pp.difficulty': 300 } });
    // 0.0015 ms × 10^14 is far beyond 2^31 - 1 ms, which a timer would fire at once.
    await expect(client.ppDifficulty(beatmap, { objectCount: 1e7 })).resolves.toBeDefined();
  });

  it('fail as unavailable without a helper', async () => {
    const client = new HelperClient({ executable: null, cacheDir: '/cache' });
    for (const call of [
      () => client.ppInfo(),
      () => client.ppStars({ beatmaps: [beatmap] }),
      () => client.ppScores({ scores: [] }),
      () => client.ppDifficulty(beatmap),
      () => client.ppPlay({ ...beatmap, snapshots: [] }),
    ]) {
      await expect(call()).rejects.toMatchObject({ name: 'HelperError', code: 'UNAVAILABLE' });
    }
  });
});
