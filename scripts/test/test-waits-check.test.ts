import { describe, expect, it } from 'vitest';
import { findFixedWaits, findSwallowedWaits, findWallClockSpans } from '../check-test-waits.mjs';

const lines = (text: string) => findFixedWaits(text).map((found) => found.line);

describe('the check for fixed waits in tests', () => {
  it('finds a call of sleep and its import', () => {
    const text = [
      "import { sleep, until } from '../../test-support/timing.ts';",
      'it("x", async () => {',
      '  await sleep(50);',
      '});',
    ].join('\n');
    expect(lines(text)).toEqual([1, 3]);
  });

  it('finds a promise that a timer resolves, however it is written', () => {
    expect(lines('await new Promise((resolve) => setTimeout(resolve, 5));')).toEqual([1]);
    expect(lines('await new Promise<void>((done) => { setTimeout(() => done(), 5); });')).toEqual([
      1,
    ]);
    expect(lines('await new Promise((r) => setTimeout(r, 5));')).toEqual([1]);
  });

  it('finds a promise written with a function or with type arguments', () => {
    expect(lines('await new Promise(function (resolve) { setTimeout(resolve, 5); });')).toEqual([
      1,
    ]);
    expect(lines('await new Promise<void>((resolve) => setTimeout(resolve, 5));')).toEqual([1]);
    expect(
      lines('await new Promise<() => void>((resolve) => setTimeout(() => resolve(() => {}), 5));'),
    ).toEqual([1]);
  });

  it('finds the promise form of the timers imported late or required', () => {
    expect(lines("const { setTimeout: pause } = await import('node:timers/promises');")).toEqual([
      1,
    ]);
    expect(lines("const timers = require('timers/promises');")).toEqual([1]);
    expect(lines("// import('node:timers/promises') in a comment")).toEqual([]);
  });

  it('finds Playwright’s waitForTimeout, as a method or by its name', () => {
    expect(lines('await page.waitForTimeout(100);')).toEqual([1]);
    expect(lines('await app.page.waitForTimeout(KEY_GAP_MS);')).toEqual([1]);
    expect(lines('const pause = (ms) => waitForTimeout(ms);')).toEqual([1]);
    expect(lines('// page.waitForTimeout(100) is a fixed wait')).toEqual([]);
    expect(lines("const script = 'page.waitForTimeout(100)';")).toEqual([]);
  });

  it('leaves alone the named real-time helpers of the e2e tests', () => {
    const text = [
      "import { quietFor, playFor, spacedBy } from './timing.ts';",
      'await quietFor(500);',
      'await playFor(2500);',
      'await spacedBy(KEY_GAP_MS);',
    ].join('\n');
    expect(findFixedWaits(text)).toEqual([]);
  });

  it('finds the promise form of the timers', () => {
    expect(lines("import { setTimeout as pause } from 'node:timers/promises';")).toEqual([1]);
  });

  it('leaves alone what is not a fixed wait', () => {
    const text = [
      "import { nextTurn, quietFor, until } from '../../test-support/timing.ts';",
      'const wait = clock.sleep(5);',
      'const options = { sleep: clock.sleep };',
      // A timer that only rejects is a deadline.
      'new Promise((resolve, reject) => { setTimeout(() => reject(new Error("late")), 5); });',
      'setTimeout(() => controller.abort(), 200);',
      'await new Promise((resolve) => resolver.push(resolve));',
    ].join('\n');
    expect(findFixedWaits(text)).toEqual([]);
  });

  it('does not read comments or the contents of strings', () => {
    const text = [
      '// await sleep(5) would be a fixed wait',
      "const script = 'await new Promise((resolve) => setTimeout(resolve, 5))';",
      'const page = `await new Promise((resolve) => setTimeout(resolve, 5))`;',
    ].join('\n');
    expect(findFixedWaits(text)).toEqual([]);
  });
});

describe('the check for wall-clock spans in end-to-end tests', () => {
  it('finds a read of Date.now(), however it is spaced', () => {
    const text = [
      'const started = Date.now();',
      'while (Date . now () < started + 5) {}',
      'const then = new Date(Date.now() - 60_000);',
    ].join('\n');
    expect(findWallClockSpans(text).map((found) => found.line)).toEqual([1, 2, 3]);
  });

  it('leaves alone the monotonic clock, dates, and comments or strings', () => {
    const text = [
      'const started = performance.now();',
      'const then = new Date(calendarNow() - 5);',
      '// Date.now() in a comment',
      "const script = 'Date.now()';",
    ].join('\n');
    expect(findWallClockSpans(text)).toEqual([]);
  });
});

describe('the check for swallowed waits in end-to-end tests', () => {
  const found = (text: string) => findSwallowedWaits(text).map(({ line }) => line);

  it('finds a click or a wait whose failure is caught and which has no limit', () => {
    const text = [
      'await page.click(\'[data-tab="gone"]\').catch(() => {});',
      'await page',
      '  .locator(row)',
      '  .first()',
      '  .waitFor()',
      '  .catch(() => undefined);',
      'const shown = await page.waitForSelector(HINT).then(() => true).catch(() => false);',
      "await page.waitForFunction(() => text('timeout')).catch(() => null);",
    ].join('\n');
    expect(found(text)).toEqual([1, 5, 7, 8]);
  });

  it('finds the wait for a request or a response, and for the box of an element', () => {
    const text = [
      "const asked = page.waitForRequest('**/scores').catch(() => null);",
      "const answered = page.waitForResponse('**/scores').catch(() => null);",
      'const box = await page.locator(row).boundingBox().catch(() => null);',
    ].join('\n');
    expect(found(text)).toEqual([1, 2, 3]);
  });

  it('finds a limit of 0, which is none', () => {
    const text = [
      'await page.click(button, { timeout: 0 }).catch(() => {});',
      'await page.click(button, { force: true, timeout : 0, }).catch(() => {});',
      'await page.click(button, { timeout: 0.5 * SECOND }).catch(() => {});',
      'await page.click(button, { timeout: 500 }).catch(() => {});',
    ].join('\n');
    expect(found(text)).toEqual([1, 2]);
  });

  it('leaves alone a call with a limit, and a catch that throws again', () => {
    const text = [
      'await page.click(button, { timeout: 1000 }).catch(() => {});',
      'await page.waitForSelector(HINT, { timeout }).then(() => true).catch(() => false);',
      'await page.waitForSelector(HINT).catch((error) => { throw new Error(why, { cause: error }); });',
    ].join('\n');
    expect(found(text)).toEqual([]);
  });

  it('leaves alone what does not wait: keys, the mouse, files, a check of now', () => {
    const text = [
      "await page.keyboard.press('Escape').catch(() => {});",
      'await page.mouse.click(5, 5).catch(() => {});',
      "await readFile(file, 'utf8').catch(() => '');",
      "await page.isVisible('.settings').catch(() => false);",
      '// page.click(button).catch(() => {}) in a comment',
    ].join('\n');
    expect(found(text)).toEqual([]);
  });
});
