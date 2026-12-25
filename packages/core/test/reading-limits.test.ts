// Files made to come to far more than they say, each read in a process of its own with little memory.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.join(import.meta.dirname, '..', 'src');

/** What `body`, with `load` for a file of `src` and `range`, returns, and how long it took. */
function alone(body: string): { value: unknown; ms: number } {
  const script = `
    const path = await import('node:path');
    const { pathToFileURL } = await import('node:url');
    const load = (file) => import(pathToFileURL(path.join(${JSON.stringify(SRC)}, file)).href);
    const range = (n) => Array.from({ length: n }, (_, i) => i);
    const { decodeStoryboard } = await load('storyboard/decode.ts');
    const run = async () => { ${body} };
    await run(); // the code is compiled
    const start = performance.now();
    const value = await run();
    console.log(JSON.stringify({ value, ms: performance.now() - start }));`;
  const out = execFileSync(
    process.execPath,
    ['--max_old_space_size=200', '--input-type=module', '-e', script],
    { encoding: 'utf8', timeout: 60_000, windowsHide: true },
  );
  return JSON.parse(out) as { value: unknown; ms: number };
}

const DOUBLING = `
  const name = (i) => '$v' + String(i).padStart(2, '0');
  const doubling = (levels) => ['[Variables]', ...range(levels).map((i) => name(i) + '=' + name(i + 1) + name(i + 1)), name(levels) + '=x', '[Events]'];
  const SPRITE = ['Sprite,Background,Centre,"a.png",0,0', ' F,0,0,10,1'];`;

describe('a storyboard whose variables double again and again', () => {
  it.each([24, 28, 30, 90])('is read at once with %i levels, its other lines too', (levels) => {
    const { value, ms } = alone(`${DOUBLING}
      const text = [...doubling(${levels}), 'Sprite,Background,Centre,"$v00",0,0', ' F,0,0,10,1', ...SPRITE].join('\\n');
      return decodeStoryboard(null, text).objects.map((object) => object.path);`);
    expect(value).toEqual(['a.png']);
    expect(ms).toBeLessThan(100);
  });

  it('is read in a bounded time when many lines come close to the longest', () => {
    const { value, ms } = alone(`${DOUBLING}
      const text = [...doubling(11), ...SPRITE, ...range(300_000).map(() => ' $v00')].join('\\n');
      return decodeStoryboard(null, text).objects.length;`);
    expect(value).toBe(1);
    expect(ms).toBeLessThan(8000);
  });
});

describe('a storyboard with many variables', () => {
  it('is read in a bounded time when its long lines have none of them but look as if', () => {
    const { value, ms } = alone(`
      const lines = range(200).map(() => ' ' + '$'.repeat(4000));
      const text = ['[Variables]', ...range(5000).map((i) => '$' + i + '=1'), '[Events]', ...lines, 'Sprite,Background,Centre,"a.png",0,0', ' F,0,0,10,1'].join('\\n');
      return decodeStoryboard(null, text).objects.length;`);
    expect(value).toBe(1);
    expect(ms).toBeLessThan(3000);
  });
});

describe('many commands of one sprite', () => {
  it.each([
    ['at the same time', '0'],
    ['from the last to the first', '200_000 - i'],
  ])('are read at once %s', (_, start) => {
    const { value, ms } = alone(`
      const lines = range(200_000).map((i) => ' F,0,' + (${start}) + ',,1');
      const text = ['[Events]', 'Sprite,Background,Centre,"a.png",0,0', ...lines].join('\\n');
      return decodeStoryboard(null, text).objects.length;`);
    expect(value).toBe(1);
    expect(ms).toBeLessThan(1500);
  });
});

describe('the triggers of a storyboard', () => {
  it('are left out when many objects have many commands for many hits', () => {
    const { value } = alone(`
      const { triggerScheduleOf } = await load('storyboard/fires.ts');
      const { createSpriteState, spriteStateAt } = await load('storyboard/state.ts');
      const lines = range(60).flatMap(() => ['Sprite,Background,Centre,"a.png",0,0', ' F,0,0,10,1', ' T,HitObjectHit', ...range(1000).map((i) => '  MX,0,' + i + ',,1')]);
      const { objects } = decodeStoryboard(null, ['[Events]', ...lines].join('\\n'));
      const schedule = triggerScheduleOf(objects, { hits: range(3000), sounds: [] });
      for (const object of objects) spriteStateAt(object, 5, createSpriteState(), schedule ?? undefined);
      return [objects.length, schedule === null];`);
    expect(value).toEqual([60, true]);
  });
});

describe('a long run of one character in the middle of a text', () => {
  it('takes no time in the path of a picture', () => {
    const { value, ms } = alone(`
      const path = 'a' + '"'.repeat(65536) + 'b';
      return decodeStoryboard(null, '[Events]\\nSprite,Background,Centre,' + path + ',0,0\\n F,0,0,10,1').objects[0].path.length;`);
    expect(value).toBe(65538);
    expect(ms).toBeLessThan(100);
  });

  it('takes no time in the name of a file', () => {
    const { value, ms } = alone(`
      const { formatFileName } = await load('export/file-name.ts');
      const values = { title: 'a' + '.'.repeat(65536) + 'b' };
      return formatFileName('{title}', values).name;`);
    expect(value).toBe('a');
    expect(ms).toBeLessThan(100);
  });
});
