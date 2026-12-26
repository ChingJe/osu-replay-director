/**
 * What the check of a folder of styles warns of in a style without refusing it: a shape of an
 * element of the HUD drawn outside the style's box, still or as it pulses with the beat, where it
 * can cover what is next to it. The shapes are found as the checks of the built-in looks find
 * them (`shape-bounds.ts`, at the steps of `beatSteps`), in the states the preview draws, with the
 * text measured without fonts.
 */

import { isSceneType, isThumbnailType } from '../style-packs/catalogue.ts';
import { ESTIMATED_MEASURER } from '../style-packs/run/estimated-measurer.ts';
import { FrameScope } from '../style-packs/run/frame-scope.ts';
import type { FrameNode } from '../style-packs/run/frame-types.ts';
import { FrameLimitError, evaluateFrame } from '../style-packs/run/frame.ts';
import { paramValues } from '../style-packs/run/param-values.ts';
import { compilePack } from '../style-packs/run/program.ts';
import { packWarnings } from '../style-packs/validate.ts';
import type { PackProgram } from '../style-packs/run/program.ts';
import { themeValues } from '../style-packs/run/theme-values.ts';
import { colourOfHex } from '../style-packs/run/values.ts';
import type { Value } from '../style-packs/run/values.ts';
import type { StylePackManifest } from '../style-packs/types.ts';
import { beatSteps } from './hud-states.ts';
import { hudCursor, hudPlay } from './look-request.ts';
import type { HudRequest } from './look-request.ts';
import { previewCases } from './preview-cases.ts';
import type { PreviewStyleInput } from './preview-styles.ts';
import { OUTSIDE_TOLERANCE, outsideBy, shapeBounds } from './shape-bounds.ts';
import type { Bounds, Edge } from './shape-bounds.ts';

/** One warning: the place in `style.json` it is about (null for the style as a whole), and what. */
export interface StyleWarning {
  readonly path: string | null;
  readonly message: string;
}

/** A number as a warning writes it: at most two decimals. */
const shown = (value: number): string => String(Number(value.toFixed(2)));

/** The frame of a HUD element's `request`, with `values` over the request's own. */
function hudFrame(
  program: PackProgram,
  manifest: StylePackManifest,
  request: HudRequest,
  values: Readonly<Record<string, Value>> = {},
): FrameNode[] {
  const scope = new FrameScope(program.vars);
  scope.values = new Map(Object.entries({ ...request.values, ...values }));
  scope.params = paramValues(manifest, request.options, request.theme);
  scope.theme = themeValues(request.theme);
  scope.box = { width: manifest.box.width, height: manifest.box.height };
  scope.time = request.time;
  scope.play = hudPlay(request);
  scope.cursor = hudCursor(request);
  scope.beginFrame();
  return evaluateFrame(program, scope, ESTIMATED_MEASURER, {
    colour: colourOfHex(request.theme.colours.text)!,
    font: 'body',
    size: 16,
    weight: 400,
  });
}

/** A shape found outside the box: how far, past which edge, and when. */
interface Stray {
  readonly shape: Bounds;
  readonly by: number;
  readonly edge: Edge;
  readonly when: string;
}

/** Keeps in `found` the stray of `name` that reaches the farthest out. */
function keepFarthest(found: Map<string, Stray>, name: string, stray: Stray): void {
  const before = found.get(name);
  if (before === undefined || stray.by > before.by) found.set(name, stray);
}

/** How a warning names a shape of a frame. */
function nameOf(shape: Bounds): string {
  return shape.id === null
    ? `a ${shape.type} with no id (give it one to find it)`
    : `the ${shape.type} "${shape.id}"`;
}

/** Where in the beat a pulse was looked at, in words. */
function beatWords(phase: number, kiai: boolean, index: number | null): string {
  const where = phase === 0 ? 'at the start of a beat' : `at beat.phase ${shown(phase)}`;
  const counted = index === null ? '' : ` on beat.index ${index}`;
  return `${where}${counted}${kiai ? ' in kiai' : ''}`;
}

/** One place in the beat a style is drawn at; `index` is null for a style that does not count beats. */
interface BeatStep {
  readonly phase: number;
  readonly kiai: boolean;
  readonly index: number | null;
}

/**
 * The beats a style that counts them is looked at on: each place in a measure of up to 7/4, a
 * chosen limit, the longest measure the editor of osu! lists
 * (https://osu.ppy.sh/wiki/en/Music_theory/Time_signature). Longer measures are not looked at.
 */
const BEAT_COUNTS = [0, 1, 2, 3, 4, 5, 6];

/** The values that count the beats: they differ from one beat of a measure to the next. */
const COUNTING_VALUES = ['beat.index', 'beat.inMeasure'];

/** The values that change from one step of the beat to the next. */
const STEPPED_VALUES = new Set(['beat.phase', 'kiai', ...COUNTING_VALUES]);

/**
 * The places in the beat a style that reads `values` is drawn at: none for a style that reads
 * none of the stepped values, as it is drawn the same at every one. Each of the beat's phase, kiai
 * and the count of beats is varied only when the style reads it, as a value it does not read
 * draws nothing different: a style that reads only kiai is drawn in and out of kiai at the start
 * of a beat, and one that reads only the count on each beat of a measure at its start, out of
 * kiai.
 *
 * @internal A test holds the steps to what the style reads.
 */
export function beatStepsFor(values: readonly string[]): BeatStep[] {
  if (!values.some((name) => STEPPED_VALUES.has(name))) return [];
  const phased = values.includes('beat.phase');
  const kiaied = values.includes('kiai');
  // What reads the beat's index or its place in the measure is looked at on beats of each kind.
  const counted = values.some((name) => COUNTING_VALUES.includes(name));
  return beatSteps()
    .filter((step) => (phased || step.phase === 0) && (kiaied || !step.kiai))
    .flatMap((step): BeatStep[] =>
      counted ? BEAT_COUNTS.map((index) => ({ ...step, index })) : [{ ...step, index: null }],
    );
}

/**
 * The shapes of an element of the HUD drawn outside its box, in each state the preview draws that
 * is not in the middle of a movement: still, when a shape is out at every step of the beat (and
 * in the state as it is), or with the beat, when it is out at some steps only.
 */
function shapesOutside(input: PreviewStyleInput): StyleWarning[] {
  const { manifest } = input;
  const cases = previewCases(manifest, input.theme, input.options).filter(
    (entry) => !entry.moving && entry.request.surface === 'hud',
  );
  const program = compilePack(manifest);
  const box = manifest.box;
  const still = new Map<string, Stray>();
  const beat = new Map<string, Stray>();
  const steps = beatStepsFor(program.values);
  for (const entry of cases) {
    const request = entry.request as HudRequest;
    const state = `in the state "${entry.state}"`;
    // By shape: the least it is out of the box at any step, and the step it is out the most.
    const reach = new Map<string, { name: string; least: number; most: Stray }>();
    const look = (frame: readonly FrameNode[], when: string): void => {
      // Shapes with no id, or the items of a repeat, share a name: their order tells them apart.
      const named = new Map<string, number>();
      for (const shape of shapeBounds(frame)) {
        const { by, edge } = outsideBy(box, shape);
        const name = `${shape.type}#${shape.id ?? ''}`;
        const place = named.get(name) ?? 0;
        named.set(name, place + 1);
        const key = `${name}#${place}`;
        const seen = reach.get(key);
        const stray = { shape, by, edge, when };
        if (seen === undefined) reach.set(key, { name, least: by, most: stray });
        else {
          seen.least = Math.min(seen.least, by);
          if (by > seen.most.by) seen.most = stray;
        }
      }
    };
    for (const { phase, kiai, index } of steps) {
      const values: Record<string, Value> = { 'beat.phase': phase, kiai };
      if (index !== null) {
        values['beat.index'] = index;
        values['beat.inMeasure'] = index;
      }
      look(
        hudFrame(program, manifest, request, values),
        `${beatWords(phase, kiai, index)} ${state}`,
      );
    }
    // The state as it is comes last: where it ties with a step, the step says where in the beat.
    look(hudFrame(program, manifest, request), state);
    // One warning by name: the farthest out of the shapes that share it.
    for (const { name, least, most } of reach.values()) {
      if (most.by <= OUTSIDE_TOLERANCE) continue;
      if (least > OUTSIDE_TOLERANCE) keepFarthest(still, name, { ...most, when: state });
      else keepFarthest(beat, name, most);
    }
  }
  const size = `${shown(box.width)} × ${shown(box.height)}`;
  const warnings: StyleWarning[] = [];
  for (const { shape, by, edge, when } of still.values()) {
    // Only the line is out when the points themselves are inside.
    const line =
      shape.reach > 0 && by <= shape.reach + OUTSIDE_TOLERANCE
        ? `: its points are inside, but half the width of its line (${shown(shape.reach)} px) lies outside them`
        : '';
    warnings.push({
      path: null,
      message: `${nameOf(shape)} is drawn ${shown(by)} px past the ${edge} edge of the style's box (${size}) ${when}, where it can cover what is next to it${line}. Move it in or make it smaller by ${shown(by)} px or more`,
    });
  }
  for (const { shape, by, edge, when } of beat.values()) {
    const scaled = Math.abs(shape.scale - 1) > 0.0005 ? `scale ${shown(shape.scale)}, ` : '';
    warnings.push({
      path: null,
      message: `${nameOf(shape)} moves past the ${edge} edge of the style's box (${size}) with the beat: at its largest (${scaled}${when}) it is drawn ${shown(by)} px outside, where it can cover what is next to it. Make it smaller or move it in by ${shown(by)} px or more, so that it stays inside at that size`,
    });
  }
  return warnings;
}

/** What the check warns of in the style `input` (as the preview draws it). */
export function styleWarnings(input: PreviewStyleInput): StyleWarning[] {
  const { manifest } = input;
  const found = packWarnings(manifest).map(({ path, message }) => ({ path, message }));
  const type = manifest.type;
  if (isSceneType(type) || isThumbnailType(type)) return found;
  try {
    return [...found, ...shapesOutside(input)];
  } catch (error) {
    if (!(error instanceof FrameLimitError)) throw error;
    return [...found, { path: null, message: error.message }];
  }
}
