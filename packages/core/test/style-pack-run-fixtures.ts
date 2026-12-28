import { expect } from 'vitest';
import { ESTIMATED_MEASURER } from '../src/style-packs/run/estimated-measurer.ts';
import { FrameScope } from '../src/style-packs/run/frame-scope.ts';
import { evaluateFrame } from '../src/style-packs/run/frame.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import type { PackEvent, ValueTrack } from '../src/style-packs/run/play-data.ts';
import type { PackCursor } from '../src/style-packs/run/scope.ts';
import { compilePack } from '../src/style-packs/run/program.ts';
import type { PackProgram } from '../src/style-packs/run/program.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';

/** Every character is half the font size wide: see `ESTIMATED_MEASURER`. */
export const MEASURER: TextMeasurer = ESTIMATED_MEASURER;

export interface FrameInput {
  values?: Record<string, Value>;
  params?: Record<string, Value>;
  theme?: Record<string, Value>;
  time?: number;
  glideTime?: number;
  play?: PackPlayData | null;
  cursor?: PackCursor | null;
  /** The plays of a comparison. */
  sides?: FrameScope['sides'];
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

const programs = new WeakMap<StylePackManifest, PackProgram>();

/** The program of `manifest`, compiled once, as the application does it. */
export function programOf(manifest: StylePackManifest): PackProgram {
  let program = programs.get(manifest);
  if (program === undefined) {
    program = compilePack(manifest);
    programs.set(manifest, program);
  }
  return program;
}

/** The frame of `manifest` with `input`. */
export function frameOf(manifest: StylePackManifest, input: FrameInput = {}): FrameNode[] {
  return framesOf(manifest, [input]).at(-1)!;
}

/** The frames of `manifest` with each of `inputs` in turn, drawn by one scope as a play is. */
export function framesOf(
  manifest: StylePackManifest,
  inputs: readonly FrameInput[],
): FrameNode[][] {
  const program = programOf(manifest);
  const scope = new FrameScope(program.vars);
  return inputs.map((input) => {
    scope.values = new Map(Object.entries(input.values ?? {}));
    scope.params = new Map(Object.entries(input.params ?? {}));
    scope.theme = new Map(Object.entries(input.theme ?? {}));
    scope.box = input.box ?? { width: manifest.box.width, height: manifest.box.height };
    scope.time = input.time ?? 0;
    scope.glideTime = input.glideTime;
    scope.play = input.play ?? null;
    scope.cursor = input.cursor ?? null;
    scope.sides = input.sides ?? null;
    scope.beginFrame();
    return evaluateFrame(program, scope, input.measurer ?? MEASURER, {
      colour: colourOfHex('#ffffff')!,
      font: 'body',
      size: 16,
      weight: 400,
    });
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
