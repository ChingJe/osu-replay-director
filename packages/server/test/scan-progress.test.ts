import { describe, expect, it } from 'vitest';
import { throttleProgress } from '../src/installs/scan-progress.ts';
import type { ScanProgress } from '../src/installs/scan-progress.ts';

describe('throttleProgress', () => {
  it('passes one report per interval, plus every phase start and end', () => {
    let time = 0;
    const heard: ScanProgress[] = [];
    const report = throttleProgress(
      (progress) => heard.push(progress),
      100,
      () => time,
    );
    report({ phase: 'songs', done: 0, total: 10 });
    time = 50;
    report({ phase: 'songs', done: 1, total: 10 });
    time = 120;
    report({ phase: 'songs', done: 2, total: 10 });
    time = 130;
    report({ phase: 'songs', done: 10, total: 10 });
    report({ phase: 'replays', done: 0, total: 3 });
    time = 140;
    report({ phase: 'replays', done: 1, total: 3 });
    expect(heard.map(({ phase, done }) => `${phase} ${done}`)).toEqual([
      'songs 0',
      'songs 2',
      'songs 10',
      'replays 0',
    ]);
  });
});
