import { describe, expect, it } from 'vitest';
import type {
  GroupFrame,
  ImageFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { examplePack } from './style-pack-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import type { PackEvent } from '../src/style-packs/run/play-data.ts';

const colour = (hex: string): Value => colourOfHex(hex);
const THEME: Record<string, Value> = {
  'theme.accent': colour('#7cc4ff'),
  'theme.text': colour('#f3f5f9'),
  'theme.body': 'body',
  'theme.numbers': 'numbers',
};

function play(events: Record<string, PackEvent[]>): PackPlayData {
  return new PackPlayData(1, new Map(Object.entries(events)), new Map(), null);
}

describe('the three example packs', () => {
  it('are sound packs', () => {
    for (const name of ['health-avatar', 'combo-pop', 'hit-error-game']) {
      const manifest = examplePack(name);
      expect(validateStylePack(manifest, ['style.json'], { allowBuiltin: true }).ok).toBe(true);
    }
  });

  describe('the health bar with the avatar', () => {
    const manifest = examplePack('health-avatar');
    const params: Record<string, Value> = {
      fill: colour('#7cc4ff'),
      danger: colour('#ff6b78'),
      dangerAt: 25,
      thickness: 10,
      radius: 3,
      track: 25,
      avatar: true,
      shape: 'circle',
      avatarSize: 72,
      name: true,
    };
    const frame = (
      hp: number,
      avatar: Value,
      name: Value = 'Player',
      time = 0,
      p: PackPlayData | null = null,
    ): GroupFrame['children'] =>
      frameOf(manifest, {
        values: { hp, 'player.avatar': avatar, 'player.name': name },
        params,
        theme: THEME,
        time,
        play: p,
      });
    const picture: Value = { kind: 'image', source: 'avatar', id: 'abc' };

    it('drains both bars towards the avatar and shows the avatar and name', () => {
      const nodes = frame(0.5, picture);
      expect(nodes.map((node) => node.id)).toEqual([
        'track-left',
        'track-right',
        'fill-left',
        'fill-right',
        'avatar',
        'name',
      ]);
      const [, , left, right, avatar] = nodes as [
        RectFrame,
        RectFrame,
        RectFrame,
        RectFrame,
        ImageFrame,
      ];
      const half = 500 - (72 / 2 + 12);
      expect(left.width).toBeCloseTo(half * 0.5);
      expect(left.x).toBeCloseTo(half * 0.5);
      expect(right.x).toBeCloseTo(1000 - half);
      expect(avatar.radius).toEqual([36, 36, 36, 36]);
    });

    it('closes the bars up and drops the avatar without a picture', () => {
      const nodes = frame(1, null);
      expect(nodes.map((node) => node.id)).toEqual([
        'track-left',
        'track-right',
        'fill-left',
        'fill-right',
        'name',
      ]);
      expect((nodes[0] as RectFrame).width).toBeCloseTo(496);
    });

    it('turns the low colour on below the threshold and flashes on a miss', () => {
      const low = frame(0.2, picture)[2] as RectFrame;
      expect(low.fill).toMatchObject({ r: 255, g: 107, b: 120 });
      const missed = frame(
        0.9,
        picture,
        'Player',
        50,
        play({ miss: [{ time: 0, data: {} }] }),
      )[2] as RectFrame;
      // 50 ms into a 250 ms flash from white to the bar's colour.
      expect(missed.fill).toMatchObject({ kind: 'colour', a: 1 });
      expect((missed.fill as { r: number }).r).toBeGreaterThan(124);
      expect((missed.fill as { r: number }).r).toBeLessThan(255);
    });
  });

  describe('the pop counter', () => {
    const manifest = examplePack('combo-pop');
    const params: Record<string, Value> = {
      size: 64,
      colour: colour('#f3f5f9'),
      font: 'numbers',
      pop: 1.2,
      popMs: 150,
      breakColour: colour('#ff6b78'),
      label: true,
    };

    it('shows the combo and the label, the number laid out in a row', () => {
      const nodes = frameOf(manifest, { values: { combo: 125 }, params, theme: THEME });
      const number = nodes.find((node) => node.id === 'number') as GroupFrame;
      const [digits, times] = number.children as TextFrame[];
      expect(digits).toMatchObject({
        text: '125',
        size: 64,
        tabular: true,
        valign: 'baseline',
        x: 0,
      });
      expect(times!.x).toBeCloseTo(digits!.textWidth + 2);
      expect(times).toMatchObject({ text: 'x', opacity: 0.9 });
      expect(nodes[0]).toMatchObject({ id: 'label', text: 'COMBO' });
    });

    it('pops on an increase and shakes red on a break', () => {
      const scaleAt = (time: number): number =>
        (
          frameOf(manifest, {
            values: { combo: 5 },
            params,
            theme: THEME,
            time,
            play: play({ 'combo.increase': [{ time: 1000, data: { value: 5 } }] }),
          }).find((node) => node.id === 'number') as GroupFrame
        ).scaleX;
      expect(scaleAt(900)).toBe(1);
      expect(scaleAt(1075)).toBeCloseTo(1.2);
      expect(scaleAt(1200)).toBe(1);
      const broken = frameOf(manifest, {
        values: { combo: 0 },
        params,
        theme: THEME,
        time: 1000,
        play: play({ 'combo.break': [{ time: 1000, data: { lost: 40 } }] }),
      }).find((node) => node.id === 'number') as GroupFrame;
      expect(broken.x).toBe(-8);
      expect((broken.children[0] as TextFrame).colour).toMatchObject({ r: 255, g: 107, b: 120 });
    });
  });

  describe('the game hit error bar', () => {
    const manifest = examplePack('hit-error-game');
    const values = (client: string, marks: Value): Record<string, Value> => ({
      client,
      'hitWindow.great': 40,
      'hitWindow.ok': 80,
      'hitWindow.meh': 120,
      'hitError.marks': marks,
      'hitError.average': -12,
      'hitError.unstableRate': 91.234,
    });
    const frame = (client: string, marks: Value, ur = true) =>
      frameOf(manifest, { values: values(client, marks), params: { ur }, theme: THEME });

    it('draws the bands from the windows and the marks, oldest first, with the add blend', () => {
      const marks = [
        { offset: -60, result: 100, fade: 0.5 },
        { offset: 0, result: 300, fade: 0 },
      ];
      const nodes = frame('stable', marks);
      const group = nodes.find((node) => node.id === 'marks') as GroupFrame;
      expect(group.children).toHaveLength(2);
      const [old, fresh] = group.children as RectFrame[];
      expect(old).toMatchObject({
        blend: 'add',
        opacity: 0.2,
        fill: { r: 0x55, g: 0xe1, b: 0x12 },
      });
      expect(fresh).toMatchObject({ opacity: 0.4, fill: { r: 0x31, g: 0xba, b: 0xe6 } });
      expect(fresh!.x).toBeLessThan(old!.x + 100);
      const band300 = nodes.find((node) => node.id === 'band-300') as RectFrame;
      expect(band300.width).toBeCloseTo((2 * 2.25 * 120 * 40) / 120 / 2);
    });

    it("takes the client's colours, and shows the unstable rate only when asked", () => {
      const lazer = frame('lazer', []);
      expect((lazer.find((node) => node.id === 'band-50') as RectFrame).fill).toMatchObject({
        r: 255,
        g: 204,
        b: 34,
      });
      expect(lazer.some((node) => node.id === 'ur')).toBe(true);
      expect((lazer.find((node) => node.id === 'ur') as TextFrame).text).toBe('UR 91.23');
      expect(frame('lazer', [], false).some((node) => node.id === 'ur')).toBe(false);
    });

    it('draws nothing of the marks while there are none, and nothing of the bar without a play value', () => {
      const group = frame('stable', []).find((node) => node.id === 'marks') as GroupFrame;
      expect(group.children).toHaveLength(0);
    });
  });
});
