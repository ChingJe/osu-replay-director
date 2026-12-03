import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppLog } from '../src/app/app-log.ts';

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'ord-app-log-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

const sink = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() });
const text = () => readFile(path.join(folder, 'ord.log'), 'utf8');

describe('the application log', () => {
  it('keeps a note in the file and shows it on the console', async () => {
    const console = sink();
    const log = createAppLog(folder, console);
    log.note('Export 01234567: started');
    log.flush();
    expect(await text()).toMatch(/ INFO {2}Export 01234567: started/);
    expect(console.log).toHaveBeenCalledWith('Export 01234567: started');
  });

  it('leaves plain information on the console, as before', async () => {
    const console = sink();
    const log = createAppLog(folder, console);
    log.info('Drew 10 frames');
    log.warn('A warning');
    log.flush();
    const file = await text();
    expect(file).not.toContain('Drew 10 frames');
    expect(file).toContain('A warning');
    expect(console.log).toHaveBeenCalledWith('Drew 10 frames');
  });
});
