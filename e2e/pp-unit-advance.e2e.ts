// A thumbnail that draws its pp unit as a text of its own ends the number `room` px before the
// unit's right edge (the `pp-text` node stands that far left of the `pp-unit` node). The room is
// worked out from a written-down advance per letter, so this reads the width PixiJS measures in
// the renderer for the unit's text in every font a theme can choose, at the unit's size and
// weight, adds the distance of the unit's shadow (the renderer counts it in the width) and pins
// the room of the built thumbnail to the widest: never narrower, and wider by no more than
// `SPARE_PX`. A font that does not load fails the check rather than being measured in its fallback.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { THUMBNAIL_BY_LOOK } from '../packages/core/src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';
import { FONT_IDS } from '../packages/core/src/theme/theme.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';

/**
 * How much wider than the widest unit the room may be, px. Rounding the room up to a whole pixel
 * adds less than one, and the advance written to three places adds under 0.15 at Facet's unit;
 * more would leave a gap before the unit that the eye sees.
 */
const SPARE_PX = 2;

type Node = Record<string, unknown>;

/** Every text node with id `id` in `node` and below. */
function textNodes(node: unknown, id: string, found: Node[] = []): Node[] {
  if (Array.isArray(node)) {
    for (const child of node) textNodes(child, id, found);
  } else if (typeof node === 'object' && node !== null) {
    const entry = node as Node;
    if (entry.type === 'text' && entry.id === id) found.push(entry);
    for (const value of Object.values(entry)) textNodes(value, id, found);
  }
  return found;
}

/** A unit of its own as the built thumbnail of a look draws it, and the room the number leaves it. */
interface Unit {
  readonly look: string;
  readonly text: string;
  readonly size: number;
  readonly weight: number;
  readonly italic: boolean;
  /** The distance of the unit's shadow, px. */
  readonly shadow: number;
  /** How far the number's right edge stands left of the unit's, px. */
  readonly room: number;
}

function units(): Unit[] {
  return LOOK_IDS.flatMap((look) => {
    const { root } = THUMBNAIL_BY_LOOK[look];
    const found = textNodes(root, 'pp-unit');
    if (found.length === 0) return [];
    const [number] = textNodes(root, 'pp-text');
    expect(found, `${look} units`).toHaveLength(1);
    expect(number, `${look} number`).toBeDefined();
    const node = found[0]!;
    // The renderer's widths are read without letter spacing, capitals or an outline, so a unit
    // with any of them would be measured as it is not drawn.
    expect(node.letterSpacing, `${look} unit spacing`).toBeUndefined();
    expect(node.uppercase, `${look} unit capitals`).toBeUndefined();
    expect(node.outline, `${look} unit outline`).toBeUndefined();
    expect(String(node.text), `${look} unit text`).toMatch(/^[^{}]+$/);
    for (const [what, value] of [
      ['unit size', node.size],
      ['unit weight', node.weight],
      ['unit x', node.x],
      ['number x', number!.x],
    ] as const) {
      expect(typeof value, `${look} ${what}`).toBe('number');
    }
    const shadow = node.shadow as { x: number; y: number } | undefined;
    return [
      {
        look,
        text: String(node.text),
        size: node.size as number,
        weight: node.weight as number,
        italic: node.italic === true,
        shadow: shadow === undefined ? 0 : Math.hypot(shadow.x, shadow.y),
        room: (node.x as number) - (number!.x as number),
      },
    ];
  });
}

describe('the room the thumbnails keep for the pp unit', () => {
  let harness: HarnessPage;

  beforeAll(async () => {
    harness = await openHarness('card-shot-harness', 'window.__lookChecks !== undefined');
  });

  afterAll(async () => {
    await harness?.close();
  });

  it('holds the widest unit with its shadow in every font, and not much more', async () => {
    const found = units();
    // Facet draws its unit as a text of its own; the check has something to measure.
    expect(found.map((unit) => unit.look)).toContain('facet');
    for (const unit of found) {
      const measured: { font: string; need: number; line: string }[] = [];
      for (const font of FONT_IDS) {
        const [width] = await harness.page.evaluate(
          ([id, size, weight, italic, texts]) =>
            window.__lookChecks!.textWidths(id, size, weight, italic, texts),
          [font, unit.size, unit.weight, unit.italic, [unit.text]] as const,
        );
        expect(width, `${unit.look} ${font}`).toBeGreaterThan(0);
        const need = width! + unit.shadow;
        measured.push({
          font,
          need,
          line: `${font} ${unit.weight}: "${unit.text}" ${width!.toFixed(2)} + shadow ${unit.shadow.toFixed(2)} = ${need.toFixed(2)} px, spare ${(unit.room - need).toFixed(2)} px`,
        });
      }
      expect(measured).toHaveLength(FONT_IDS.length);
      const widest = measured.reduce((most, next) => (next.need > most.need ? next : most));
      const report = [
        `${unit.look}: room ${unit.room} px at ${unit.size} px, the widest is ${widest.font}`,
        ...measured.map(({ line }) => line),
      ].join('\n');
      expect(unit.room, report).toBeGreaterThanOrEqual(widest.need);
      expect(unit.room - widest.need, report).toBeLessThanOrEqual(SPARE_PX);
    }
  });
});
