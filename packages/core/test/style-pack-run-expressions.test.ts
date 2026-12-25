import { describe, expect, it } from 'vitest';
import { frameOf, packWith, playData, programOf, textOf } from './style-pack-run-fixtures.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';

const text = (
  expression: string,
  values: Record<string, never | number | string | boolean | null> = {},
): string | null => textOf(`{${expression}}`, { values });

describe('style pack expressions at run time', () => {
  it('compiles an expression a pack writes in several places once', () => {
    const { root, values } = programOf(
      packWith({
        root: [
          { type: 'rect', x: 'combo * 2', width: 'combo + 1', height: 4 },
          { type: 'rect', x: 'combo * 2', width: 4, height: 'combo * 2' },
        ],
      }),
    );
    const [first, second] = root;
    expect(second!.props.get('x')).toBe(first!.props.get('x'));
    expect(second!.props.get('height')).toBe(first!.props.get('x'));
    expect(first!.props.get('width')).not.toBe(first!.props.get('x'));
    expect(values).toEqual(['combo']);
  });

  it('does arithmetic with the usual precedence', () => {
    expect(text('1 + 2 * 3')).toBe('7');
    expect(text('(1 + 2) * 3')).toBe('9');
    expect(text('10 - 4 - 3')).toBe('3');
    expect(text('7 / 2')).toBe('3.5');
    expect(text('-score + 5', { score: 2 })).toBe('3');
  });

  it('compares and combines conditions', () => {
    expect(text("combo > 10 ? 'high' : 'low'", { combo: 11 })).toBe('high');
    expect(text("combo >= 10 ? 'high' : 'low'", { combo: 10 })).toBe('high');
    expect(text("combo < 10 ? 'a' : 'b'", { combo: 10 })).toBe('b');
    expect(text("combo <= 10 ? 'a' : 'b'", { combo: 10 })).toBe('a');
    expect(text("hp == 1 ? 'full' : 'part'", { hp: 1 })).toBe('full');
    expect(text("hp != 1 ? 'part' : 'full'", { hp: 1 })).toBe('full');
    expect(text("not failed ? 'on' : 'off'", { failed: false })).toBe('on');
    expect(text("failed and combo > 1 ? 'a' : 'b'", { failed: true, combo: 2 })).toBe('a');
    expect(text("failed or combo > 1 ? 'a' : 'b'", { failed: false, combo: 2 })).toBe('a');
  });

  it('compares texts and colours by value', () => {
    expect(text("client == 'stable' ? 'S' : 'L'", { client: 'stable' })).toBe('S');
    expect(text("client == 'stable' ? 'S' : 'L'", { client: 'lazer' })).toBe('L');
    const [node] = frameOf(
      packWith({
        root: [
          { type: 'rect', width: 4, height: 4, fill: "client == 'stable' ? #31bae6 : #66ccff" },
        ],
      }),
      { values: { client: 'stable' } },
    );
    expect(node).toMatchObject({ fill: colourOfHex('#31bae6') });
  });

  it('gives no value for arithmetic with missing data, and ?? supplies one', () => {
    expect(text('pp + 1', { pp: null })).toBeNull();
    expect(text('(pp + 1) ?? 7', { pp: null })).toBe('7');
    expect(text('pp ?? 0', { pp: null })).toBe('0');
    expect(text('pp ?? 0', { pp: 12 })).toBe('12');
    expect(text("pp == null ? 'none' : 'some'", { pp: null })).toBe('none');
    expect(text('pp < 3 ? 1 : 2', { pp: null })).toBe('2');
    expect(text('1 / 0')).toBeNull();
    expect(text('0 / 0')).toBeNull();
  });

  it('leaves out a text with a part that has no value, and a node with a property that has none', () => {
    expect(
      textOf('UR {fixed(hitError.unstableRate, 2)}', { values: { 'hitError.unstableRate': null } }),
    ).toBeNull();
    const manifest = packWith({
      root: [{ type: 'rect', width: 10, height: 10, x: 'pp', fill: '#ffffff' }],
    });
    expect(frameOf(manifest, { values: { pp: null } })).toHaveLength(0);
    expect(frameOf(manifest, { values: { pp: 5 } })).toHaveLength(1);
  });

  it('calls every math function', () => {
    expect(text('min(3, 1, 2)')).toBe('1');
    expect(text('max(3, 1, 2)')).toBe('3');
    expect(text('clamp(15, 0, 10)')).toBe('10');
    expect(text('clamp(-5, 0, 10)')).toBe('0');
    expect(text('abs(-4)')).toBe('4');
    expect(text('round(2.5)')).toBe('3');
    expect(text('floor(2.9)')).toBe('2');
    expect(text('ceil(2.1)')).toBe('3');
    expect(text('mod(7, 3)')).toBe('1');
    expect(text('mod(-1, 3)')).toBe('2');
    expect(text('lerp(10, 20, 0.25)')).toBe('12.5');
    expect(text('min(hp, 1)', { hp: null })).toBeNull();
  });

  it('formats numbers', () => {
    expect(text('fixed(3.14159, 2)')).toBe('3.14');
    expect(text('fixed(2, 0)')).toBe('2');
    expect(text('thousands(1234567.6)')).toBe('1,234,568');
    expect(text('thousands(999)')).toBe('999');
    expect(text('pad(7, 3)')).toBe('007');
    expect(text('pad(1234, 2)')).toBe('1234');
  });

  it('works with colours: alpha, mix and gradients', () => {
    const manifest = packWith({
      root: [
        { type: 'rect', width: 4, height: 4, fill: 'alpha(#ff0000, 0.5)' },
        { type: 'rect', width: 4, height: 4, fill: 'mix(#000000, #ffffff, 0.5)' },
        {
          type: 'rect',
          width: 4,
          height: 4,
          fill: 'linear-gradient(90deg, #ffffff, #00000000 80%)',
        },
      ],
    });
    const [alpha, mix, gradient] = frameOf(manifest);
    expect(alpha).toMatchObject({ fill: { r: 255, g: 0, b: 0, a: 0.5 } });
    expect(mix).toMatchObject({ fill: { r: 127.5, g: 127.5, b: 127.5, a: 1 } });
    expect(gradient).toMatchObject({
      fill: {
        kind: 'gradient',
        angle: 90,
        stops: [
          { colour: { r: 255, a: 1 }, at: null },
          { colour: { a: 0 }, at: 0.8 },
        ],
      },
    });
  });

  it('gives the relative luminance of a colour with luma()', () => {
    const luma = (colour: string, theme: Record<string, never> = {}): number =>
      Number(textOf(`{luma(${colour})}`, { theme }));
    expect(luma('#000000')).toBe(0);
    expect(luma('#ffffff')).toBeCloseTo(1, 12);
    // Worked out by hand from the WCAG 2.x definition (linearise each channel, then weight).
    expect(luma('#161616')).toBeCloseTo(0.00802, 5);
    expect(luma('#e6e1d6')).toBeCloseTo(0.7553, 4);
    expect(luma('#ff0000')).toBeCloseTo(0.2126, 12);
    expect(luma('#00ff00')).toBeCloseTo(0.7152, 12);
    expect(luma('#0000ff')).toBeCloseTo(0.0722, 12);
    // The alpha is ignored.
    expect(luma('alpha(#ffffff, 0.1)')).toBeCloseTo(1, 12);
    // A role of the theme, and a value of the colour from a mix.
    expect(
      luma('theme.text', {
        'theme.text': { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as never,
      }),
    ).toBeCloseTo(1, 12);
    expect(luma('mix(#000000, #ffffff, 0.5)')).toBeCloseTo(0.214, 4);
  });

  it('gives the opacity of a colour with opacity()', () => {
    const opacity = (colour: string): number =>
      Number(textOf(`{opacity(${colour})}`, {}, { formatVersion: 5 }));
    expect(opacity('#000000')).toBe(1);
    expect(opacity('#ffffff80')).toBeCloseTo(128 / 255, 5);
    expect(opacity('alpha(#ffffff, 0.25)')).toBe(0.25);
  });

  it('reads units: ms and s become milliseconds, a percentage a fraction', () => {
    expect(text('1.5s + 200ms')).toBe('1700');
    expect(text('50% * 10')).toBe('5');
  });

  it('reads parameters and variables, and the theme', () => {
    const manifest = packWith({
      params: [{ key: 'size', kind: 'number', label: 'Size', default: 4, min: 1, max: 9, step: 1 }],
      vars: { double: 'var(--size) * 2', both: 'var(--double) + 1' },
      root: [{ type: 'text', text: '{var(--both)} {theme.accent == #ffffff ? 1 : 0}' }],
    });
    const [node] = frameOf(manifest, {
      params: { size: 4 },
      theme: { 'theme.accent': colourOfHex('#ffffff')! },
    });
    expect(node).toMatchObject({ text: '9 1' });
  });

  it('works out a variable once per frame', () => {
    const manifest = packWith({
      vars: { shown: 'combo + 1' },
      root: [
        { type: 'text', text: '{var(--shown)}' },
        { type: 'text', text: '{var(--shown) * 2}' },
      ],
    });
    const nodes = frameOf(manifest, { values: { combo: 4 } });
    expect(nodes.map((node) => (node.type === 'text' ? node.text : ''))).toEqual(['5', '10']);
  });

  it('has no way to reach what a pack should not: names that are not own values read nothing', () => {
    // The validator refuses these names; the evaluator must not find an inherited member either.
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const manifest = packWith({ root: [{ type: 'text', text: 'x' }] });
      expect(frameOf(manifest, { values: { [name]: 1 } })).toHaveLength(1);
    }
  });

  it('reads since() in real ms, with the clock rate', () => {
    const play = playData({ miss: [{ time: 1000, data: {} }] }, {}, 1.5);
    expect(textOf('{since(miss)}', { time: 2500, play })).toBe('1000');
    expect(textOf('{since(miss)}', { time: 500, play })).toBeNull();
    expect(textOf('{since(miss) ?? -1}', { time: 500, play })).toBe('-1');
  });
});
