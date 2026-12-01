import { expect } from 'vitest';
import { FrameScope } from '../src/style-packs/run/frame-scope.ts';
import { evaluateFrame } from '../src/style-packs/run/frame.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import type { PackEvent, ValueTrack } from '../src/style-packs/run/play-data.ts';
import { compilePack } from '../src/style-packs/run/program.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';

/**
 * Every character is half the font size wide, and a shadow adds its distance to the width as
 * PixiJS does; the ascent is 0.8 of the size and the descent 0.2, a line the size high. A text
 * that wraps breaks at spaces, and inside a word that is longer than the line.
 */
export const MEASURER: TextMeasurer = {
  measure: (run) => {
    const glyph = run.size * 0.5 + run.letterSpacing;
    const widthOf = (text: string): number => [...text].length * glyph;
    const lines =
      run.wrapWidth === undefined ? [run.text] : breakLines(run.text, run.wrapWidth, glyph);
    return {
      width: Math.max(...lines.map(widthOf)) + run.shadowDistance,
      ascent: run.size * 0.8,
      descent: run.size * 0.2,
      capHeight: run.size * 0.7,
      leftBearing: 0,
      rightBearing: 0,
      lines: lines.map(widthOf),
      lineHeight: run.size * (run.lineHeight ?? 1),
    };
  },
};

/** Greedy word wrap of `text` into lines of at most `width`, each character `glyph` wide. */
function breakLines(text: string, width: number, glyph: number): string[] {
  const fit = Math.max(1, Math.floor(width / glyph));
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    let rest = [...word];
    const joined = line === '' ? rest.length : [...line].length + 1 + rest.length;
    if (joined <= fit) {
      line = line === '' ? word : `${line} ${word}`;
      continue;
    }
    if (line !== '') lines.push(line);
    line = '';
    while (rest.length > fit) {
      lines.push(rest.slice(0, fit).join(''));
      rest = rest.slice(fit);
    }
    line = rest.join('');
  }
  lines.push(line);
  return lines;
}

export interface FrameInput {
  values?: Record<string, Value>;
  params?: Record<string, Value>;
  theme?: Record<string, Value>;
  time?: number;
  play?: PackPlayData | null;
  box?: { width: number; height: number };
  /** What measures the texts; the fixed-width {@link MEASURER} when left out. */
  measurer?: TextMeasurer;
}

/** A pack made of `parts` laid over the smallest sound pack; it must pass the validator. */
export function packWith(parts: Record<string, unknown>, type = 'score'): StylePackManifest {
  const json = { ...minimalPack(), id: `test:${type}.run`, type, ...parts };
  const files = ['style.json'];
  for (const table of [parts.assets, parts.fonts]) {
    for (const entry of Object.values((table ?? {}) as Record<string, { file: string }>))
      files.push(entry.file);
  }
  const result = validateStylePack(json, files);
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
  return result.pack.manifest;
}

export function playData(
  events: Record<string, PackEvent[]> = {},
  tracks: Record<string, ValueTrack> = {},
  clockRate = 1,
): PackPlayData {
  return new PackPlayData(
    clockRate,
    new Map(Object.entries(events)),
    new Map(Object.entries(tracks)),
    null,
  );
}

/** The frame of `manifest` with `input`. */
export function frameOf(manifest: StylePackManifest, input: FrameInput = {}): FrameNode[] {
  const program = compilePack(manifest);
  const scope = new FrameScope(program.vars);
  scope.values = new Map(Object.entries(input.values ?? {}));
  scope.params = new Map(Object.entries(input.params ?? {}));
  scope.theme = new Map(Object.entries(input.theme ?? {}));
  scope.box = input.box ?? { width: manifest.box.width, height: manifest.box.height };
  scope.time = input.time ?? 0;
  scope.play = input.play ?? null;
  scope.beginFrame();
  return evaluateFrame(program, scope, input.measurer ?? MEASURER, {
    colour: colourOfHex('#ffffff')!,
    font: 'body',
    size: 16,
    weight: 400,
  });
}

/** The text of a one-node pack whose text is `template`. */
export function textOf(
  template: string,
  input: FrameInput = {},
  extra: Record<string, unknown> = {},
): string | null {
  const manifest = packWith({ root: [{ type: 'text', text: template }], ...extra });
  const [node] = frameOf(manifest, input);
  if (node === undefined) return null;
  if (node.type !== 'text') throw new Error('not a text node');
  return node.text;
}

export function only<T extends FrameNode['type']>(
  nodes: readonly FrameNode[],
  type: T,
): Extract<FrameNode, { type: T }> {
  expect(nodes).toHaveLength(1);
  const [node] = nodes;
  expect(node!.type).toBe(type);
  return node as Extract<FrameNode, { type: T }>;
}
