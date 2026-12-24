/**
 * The letters of a style pack as the program draws them in a made-up play, for the outline and
 * shadow rows: before it, in it and just after a combo break, a card once it has come in.
 */

import { SAMPLE_SCENE_DATA } from '../scenes/sample-scene-data.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { ESTIMATED_MEASURER } from './run/estimated-measurer.ts';
import { PlaceTimeline } from './run/follow-places.ts';
import { FrameScope } from './run/frame-scope.ts';
import type { FrameNode, FrameOutline, FrameShadow, TextFrame } from './run/frame-types.ts';
import { evaluateFrame } from './run/frame.ts';
import { paramValues } from './run/param-values.ts';
import { PackPlayData } from './run/play-data.ts';
import type { PackEvent } from './run/play-data.ts';
import { compilePack } from './run/program.ts';
import type { PackProgram } from './run/program.ts';
import { scenePlayData } from './run/scene-play.ts';
import { sceneValues } from './run/scene-values.ts';
import { TAG_LETTERS, letterTag } from './run/theme-outline.ts';
import type { LetterTag } from './run/theme-outline.ts';
import { themeValues, roleColour } from './run/theme-values.ts';
import type { Value } from './run/values.ts';
import { AFTER_BREAK, START_VALUES, TIME, middle } from './sample-play.ts';
import { sceneClock, sceneTimingOf } from './scene-timing.ts';
import type { StylePackManifest } from './types.ts';

/** A text of a frame: how high its letters are, the edge drawn round them and their shadow. */
export interface DrawnText extends LetterTag {
  readonly size: number;
  readonly outline: FrameOutline | null;
  /** Null for letters that are not seen, too. */
  readonly shadow: FrameShadow | null;
}

/** A moment the pack is drawn at. */
export interface Moment {
  readonly values: ReadonlyMap<string, Value>;
  readonly time: number;
  readonly play: PackPlayData;
}

/** A moment of a play that has `events`, the play's row fourth on a board that follows it. */
export function ofPlay(
  values: Readonly<Record<string, Value>>,
  time: number,
  events: Readonly<Record<string, readonly PackEvent[]>> = {},
): Moment {
  const places = new PlaceTimeline([{ time: Number.NEGATIVE_INFINITY, place: 3, known: true }]);
  return {
    values: new Map(Object.entries({ ...middle(), ...values, time, beatmapTime: time })),
    time,
    play: new PackPlayData(
      1,
      new Map(Object.entries(events)),
      new Map(),
      null,
      new Map(),
      new Map(),
      () => places,
    ),
  };
}

function momentsOf(manifest: Readonly<StylePackManifest>): Moment[] {
  const { scene } = manifest;
  if (scene === undefined) {
    return [
      ofPlay(START_VALUES, 0),
      ofPlay({}, TIME),
      // At a speed of its own too: a style writes such a speed only then.
      ofPlay(
        { ...AFTER_BREAK.values, rate: 1.37, 'rate.normal': 1.5 },
        AFTER_BREAK.time,
        AFTER_BREAK.events,
      ),
    ];
  }
  const timing = sceneTimingOf({ ...manifest, scene });
  const clock = sceneClock(timing, timing.settle, timing.natural);
  const values = sceneValues(SAMPLE_SCENE_DATA);
  values.set('scene.time', clock.time);
  values.set('scene.length', clock.length);
  return [{ values, time: clock.time, play: scenePlayData(clock) }];
}

/** Whether the letters of `node` themselves show, a gradient's stops having their own opacity. */
const areSeen = ({ colour, gradient }: TextFrame): boolean =>
  colour.a > 0 || gradient !== undefined;

function collect(nodes: readonly FrameNode[], into: DrawnText[]): void {
  for (const node of nodes) {
    if (node.opacity === 0) continue;
    if (node.type === 'group') collect(node.children, into);
    // An edge takes the opacity of its letters: with none, neither is seen.
    if (node.type !== 'text' || node.text === '' || node.outline?.colour.a === 0) continue;
    const tag = letterTag(node);
    if (tag === undefined) continue;
    const shadow = areSeen(node) ? node.shadow : null;
    into.push({ ...tag, size: node.size, outline: node.outline ?? null, shadow });
  }
}

const PROGRAMS = new WeakMap<Readonly<StylePackManifest>, PackProgram>();

function programOf(manifest: Readonly<StylePackManifest>): PackProgram {
  let program = PROGRAMS.get(manifest);
  if (program === undefined) {
    program = compilePack(manifest);
    PROGRAMS.set(manifest, program);
  }
  return program;
}

/**
 * The frames `manifest` draws with the option values `options` under `theme`, moment by moment, the
 * group of letters marked on every text; none where the pack cannot be drawn (the renderer then
 * shows nothing either).
 */
export function drawnFrames(
  manifest: Readonly<StylePackManifest>,
  options: OptionValues,
  theme: Readonly<ComponentTheme>,
  moments?: readonly Moment[],
): FrameNode[][] {
  // Roles are marked on the colours only where a theme has groups: without them none is told apart.
  const marked: ComponentTheme = {
    ...theme,
    text: { ...theme.text, outlineGroups: theme.text.outlineGroups ?? {} },
  };
  try {
    const program = programOf(manifest);
    const params = paramValues(manifest, options, marked);
    const values = new Map(themeValues(marked)).set(TAG_LETTERS, true);
    const { box } = manifest;
    return (moments ?? momentsOf(manifest)).map((moment) => {
      const scope = new FrameScope(program.vars);
      scope.values = new Map(moment.values);
      scope.params = params;
      scope.theme = values;
      scope.box = {
        width: Math.max(box.width, box.minWidth ?? 0),
        height: Math.max(box.height, box.minHeight ?? 0),
      };
      scope.time = moment.time;
      scope.play = moment.play;
      scope.beginFrame();
      const root = {
        colour: roleColour(marked, 'text'),
        font: 'body',
        size: 16,
        weight: 400,
      };
      return evaluateFrame(program, scope, ESTIMATED_MEASURER, root);
    });
  } catch {
    return [];
  }
}

/** The texts of the frames {@link drawnFrames} gives. */
export function drawnTexts(...of: Parameters<typeof drawnFrames>): DrawnText[] {
  const texts: DrawnText[] = [];
  for (const frame of drawnFrames(...of)) collect(frame, texts);
  return texts;
}
