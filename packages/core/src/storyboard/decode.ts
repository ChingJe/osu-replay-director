/**
 * Reads the storyboard of a beatmap: the `[Events]` of its `.osu` and then the `.osb` of its set,
 * as osu!lazer's `LegacyStoryboardDecoder` does (MIT license; see THIRD_PARTY_NOTICES.md): the
 * variables are plain text substitutions, a line that cannot be read is skipped, and the commands
 * under a sprite belong to it by how far they are indented.
 */

import { isVideoFile } from '../beatmap/parser.ts';
import { splitLines } from '../text.ts';
import { GroupBuilder } from './command-list.ts';
import { objectLifetime } from './lifetime.ts';
import {
  FieldError,
  MAX_COORDINATE_VALUE,
  parseDouble,
  parseFloat32,
  parseInt32,
  radiansToDegrees32,
} from './numbers.ts';
import type {
  AnimationFrames,
  CommandGroup,
  LoopGroup,
  Origin,
  Storyboard,
  StoryboardElement,
  StoryboardLayer,
  StoryboardObject,
  StoryboardSample,
  StoryboardSource,
  StoryProperty,
  TriggerGroup,
} from './types.ts';

const f32 = Math.fround;

const SECTIONS = [
  'General',
  'Editor',
  'Metadata',
  'Difficulty',
  'Events',
  'TimingPoints',
  'Colours',
  'HitObjects',
  'Variables',
  'Fonts',
  'CatchTheBeat',
  'Mania',
];

const EVENT_TYPES = ['Background', 'Video', 'Break', 'Colour', 'Sprite', 'Sample', 'Animation'];
const STORY_LAYERS = ['Background', 'Fail', 'Pass', 'Foreground', 'Overlay', 'Video'];
const ORIGINS = [
  'TopLeft',
  'Centre',
  'CentreLeft',
  'TopRight',
  'BottomCentre',
  'TopCentre',
  'Custom',
  'CentreRight',
  'BottomLeft',
  'BottomRight',
];
const ANIMATION_LOOPS = ['LoopForever', 'LoopOnce'];

/** Where each origin puts the position on the picture (the framework's anchors). */
const ORIGIN_POSITIONS: readonly Origin[] = [
  { x: 0, y: 0 }, // TopLeft
  { x: 0.5, y: 0.5 }, // Centre
  { x: 0, y: 0.5 }, // CentreLeft
  { x: 1, y: 0 }, // TopRight
  { x: 0.5, y: 1 }, // BottomCentre
  { x: 0.5, y: 0 }, // TopCentre
  { x: 0, y: 0 }, // Custom (drawn as TopLeft)
  { x: 1, y: 0.5 }, // CentreRight
  { x: 0, y: 1 }, // BottomLeft
  { x: 1, y: 1 }, // BottomRight
];

/** The newest `.osu` format version, assumed for a file that says none. */
const LATEST_VERSION = 14;

/** What a name or a number written in a field means, as .NET's `Enum.Parse` reads it. */
function enumValue(text: string | undefined, names: readonly string[]): number {
  if (text === undefined) throw new FieldError('missing field');
  const value = text.trim();
  if (/^[+-]?\d+$/.test(value)) {
    const number = Number(value);
    if (number < -2147483648 || number > 2147483647) throw new FieldError('overflow');
    return number;
  }
  const index = names.indexOf(value);
  if (index < 0) throw new FieldError(`unknown name: ${value}`);
  return index;
}

/** `Math.Round`: halves go to the even number. */
function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** The picture's path as osu!lazer cleans it: doubled backslashes, quotes, then `/` separators. */
function cleanFilename(path: string | undefined): string {
  if (path === undefined) throw new FieldError('missing field');
  return path
    .replaceAll('\\\\', '\\')
    .replace(/^"+|"+$/g, '')
    .replaceAll('\\', '/');
}

function field(split: readonly string[], index: number): string {
  const value = split[index];
  if (value === undefined) throw new FieldError(`missing field ${index}`);
  return value;
}

interface LoopDraft {
  readonly builder: GroupBuilder;
  readonly loopStart: number;
  readonly totalIterations: number;
}

interface TriggerDraft {
  readonly builder: GroupBuilder;
  readonly name: string;
  readonly start: number;
  readonly end: number;
  readonly groupNumber: number;
}

interface ObjectDraft {
  readonly draft: 'object';
  readonly kind: StoryboardObject['kind'];
  readonly layer: string;
  readonly source: StoryboardSource;
  readonly path: string;
  readonly origin: Origin;
  readonly x: number;
  readonly y: number;
  readonly frames: AnimationFrames | null;
  readonly videoOffset: number | null;
  readonly main: GroupBuilder;
  readonly loops: LoopDraft[];
  readonly triggers: TriggerDraft[];
}

type Draft = ObjectDraft | StoryboardSample;

interface LayerDraft {
  readonly name: string;
  readonly depth: number;
  readonly masking: boolean;
  readonly visibleWhenPassing: boolean;
  readonly visibleWhenFailing: boolean;
  readonly elements: Draft[];
}

class StoryboardReader {
  private readonly layers = new Map<string, LayerDraft>();
  private readonly variables = new Map<string, string>();
  /** The depth the next layer that is not one of the six goes in: in front of the foreground. */
  private minimumLayerDepth = 0;
  private widescreen = false;
  private useSkinSprites = false;
  private formatVersion = LATEST_VERSION;

  /** The sprite the lines under it belong to, and the group of commands they are added to. */
  private current: ObjectDraft | null = null;
  private group: GroupBuilder | null = null;

  constructor() {
    this.addLayer('Video', 4, false);
    this.addLayer('Background', 3);
    this.addLayer('Fail', 2, true, false, true);
    this.addLayer('Pass', 1, true, true, false);
    this.addLayer('Foreground', 0);
    this.addLayer('Overlay', -2147483648);
  }

  private addLayer(
    name: string,
    depth: number,
    masking = true,
    visibleWhenPassing = true,
    visibleWhenFailing = true,
  ): LayerDraft {
    const layer: LayerDraft = {
      name,
      depth,
      masking,
      visibleWhenPassing,
      visibleWhenFailing,
      elements: [],
    };
    this.layers.set(name, layer);
    return layer;
  }

  private layer(name: string): LayerDraft {
    return this.layers.get(name) ?? this.addLayer(name, --this.minimumLayerDepth);
  }

  /** Reads one file; `primary` is the `.osu`, the other is the `.osb` of the set. */
  read(text: string, primary: boolean): void {
    const source: StoryboardSource = primary ? 'beatmap' : 'shared';
    let section = 'General';
    for (const raw of splitLines(text)) {
      if (raw.trim() === '' || raw.trimStart().startsWith('//')) continue;
      let line = raw;
      if (section !== 'Metadata') {
        // A comment is cut off from a `//` that is not at the very start.
        const comment = line.indexOf('//');
        if (comment > 0) line = line.slice(0, comment);
      }
      line = line.trimEnd();
      if (line.startsWith('[') && line.endsWith(']')) {
        const name = line.slice(1, -1);
        const trimmed = name.trim();
        // A section that is not known is read like the first one, as osu!lazer does; a number is
        // a section too, whether it is one of the twelve or not.
        if (SECTIONS.includes(trimmed)) section = trimmed;
        else if (/^[+-]?\d+$/.test(trimmed)) section = SECTIONS[Number(trimmed)] ?? 'Other';
        else section = 'General';
        continue;
      }
      try {
        if (section === 'General') this.general(line);
        else if (section === 'Events') this.event(line, source);
        else if (section === 'Variables') this.variable(line);
      } catch (error) {
        if (!(error instanceof FieldError)) throw error;
        // The line is skipped.
      }
    }
  }

  setFormatVersion(version: number): void {
    this.formatVersion = version;
  }

  private general(line: string): void {
    const colon = line.indexOf(':');
    const key = (colon < 0 ? line : line.slice(0, colon)).trim();
    const value = colon < 0 ? '' : line.slice(colon + 1).trim();
    if (key === 'UseSkinSprites') this.useSkinSprites = value === '1';
    else if (key === 'WidescreenStoryboard') this.widescreen = parseInt32(value) === 1;
  }

  private variable(line: string): void {
    const equals = line.indexOf('=');
    const key = equals < 0 ? line : line.slice(0, equals);
    const value = equals < 0 ? '' : line.slice(equals + 1);
    this.variables.set(key, value);
  }

  /** Each variable is put in once, in the order they were declared. */
  private withVariables(line: string): string {
    if (!line.includes('$')) return line;
    let result = line;
    for (const [name, value] of this.variables) {
      if (name === '') throw new FieldError('empty variable name');
      // Same output as `replaceAll`, several times faster when most variables are absent.
      if (result.includes(name)) result = result.split(name).join(value);
    }
    return result;
  }

  private event(text: string, source: StoryboardSource): void {
    const decoded = this.withVariables(text);
    let depth = 0;
    while (decoded[depth] === ' ' || decoded[depth] === '_') depth++;
    const split = decoded.slice(depth).split(',');
    if (depth === 0) {
      this.current = null;
      this.declaration(split, source);
    } else {
      if (depth < 2) this.group = this.current?.main ?? null;
      this.command(split);
    }
  }

  private declaration(split: readonly string[], source: StoryboardSource): void {
    const type = enumValue(split[0], EVENT_TYPES);
    switch (type) {
      case 0: // Background: only its offset, which nothing uses
        if (split.length > 4) {
          parseFloat32(field(split, 3));
          parseFloat32(field(split, 4));
        }
        return;
      case 1: {
        const offset = parseInt32(field(split, 1));
        const path = cleanFilename(split[2]);
        // A picture named as a video is an old beatmap's background, not a video.
        if (!isVideoFile(path)) return;
        const draft = this.newObject('video', 'Video', source, path, 1, 0, 0, null, offset);
        this.layer('Video').elements.push(draft);
        this.current = draft;
        return;
      }
      case 4:
      case 6: {
        const layerName = String(this.layerName(field(split, 1)));
        const origin = this.origin(field(split, 2));
        const path = cleanFilename(split[3]);
        const x = parseFloat32(field(split, 4), MAX_COORDINATE_VALUE);
        const y = parseFloat32(field(split, 5), MAX_COORDINATE_VALUE);
        let frames: AnimationFrames | null = null;
        if (type === 6) {
          const count = parseInt32(field(split, 6));
          let delay = parseDouble(field(split, 7));
          if (this.formatVersion < 6) {
            // Taken from osu!stable as it is: a frame delay in 1/60 s steps, rounded.
            delay = roundHalfEven(0.015 * delay) * 1.186 * f32(1000 / 60);
          }
          const loop = split.length > 8 ? enumValue(split[8], ANIMATION_LOOPS) : 0;
          frames = { count, delay, loopOnce: loop === 1 };
        }
        const draft = this.newObject(
          type === 6 ? 'animation' : 'sprite',
          layerName,
          source,
          path,
          origin,
          x,
          y,
          frames,
          null,
        );
        this.layer(layerName).elements.push(draft);
        this.current = draft;
        return;
      }
      case 5: {
        const time = parseDouble(field(split, 1));
        const layerName = String(this.layerName(field(split, 2)));
        const path = cleanFilename(split[3]);
        const volume = split.length > 4 ? parseFloat32(field(split, 4)) : 100;
        this.layer(layerName).elements.push({
          kind: 'sample',
          layer: layerName,
          source,
          path,
          time,
          volume: Math.trunc(volume),
        });
        return;
      }
      default:
      // A break, a background colour, or a number that is no event: nothing a storyboard shows.
    }
  }

  private layerName(text: string): string {
    const value = enumValue(text, STORY_LAYERS);
    return value >= 0 && value < STORY_LAYERS.length ? STORY_LAYERS[value]! : String(value);
  }

  /** The index of an origin in {@link ORIGIN_POSITIONS}; one that is not known is the top left. */
  private origin(text: string): number {
    const value = enumValue(text, ORIGINS);
    return value >= 0 && value < ORIGINS.length ? value : 0;
  }

  private newObject(
    kind: StoryboardObject['kind'],
    layer: string,
    source: StoryboardSource,
    path: string,
    origin: number,
    x: number,
    y: number,
    frames: AnimationFrames | null,
    videoOffset: number | null,
  ): ObjectDraft {
    return {
      draft: 'object',
      kind,
      layer,
      source,
      path,
      origin: ORIGIN_POSITIONS[origin]!,
      x,
      y,
      frames,
      videoOffset,
      main: new GroupBuilder(),
      loops: [],
      triggers: [],
    };
  }

  private command(split: readonly string[]): void {
    const type = field(split, 0);
    const object = this.current;
    if (type === 'T') {
      const name = field(split, 1);
      const start = split.length > 2 ? parseDouble(field(split, 2)) : -Number.MAX_VALUE;
      const end = split.length > 3 ? parseDouble(field(split, 3)) : Number.MAX_VALUE;
      // The number is negated, as osu!stable does.
      const groupNumber = split.length > 4 ? -parseInt32(field(split, 4)) : 0;
      if (object === null) {
        this.group = null;
        return;
      }
      const builder = new GroupBuilder();
      object.triggers.push({ builder, name, start, end, groupNumber });
      this.group = builder;
      return;
    }
    if (type === 'L') {
      const start = parseDouble(field(split, 1));
      const count = parseInt32(field(split, 2));
      if (object === null) {
        this.group = null;
        return;
      }
      // Zero and one pass are both one pass.
      const builder = new GroupBuilder(start);
      object.loops.push({ builder, loopStart: start, totalIterations: Math.max(0, count - 1) + 1 });
      this.group = builder;
      return;
    }

    const parts = [...split];
    if (field(parts, 3) === '') parts[3] = field(parts, 2);
    const easing = parseInt32(field(parts, 1));
    const start = parseDouble(field(parts, 2));
    const end = parseDouble(field(parts, 3));
    const group = this.group;
    const add = (property: StoryProperty, from: readonly number[], to: readonly number[]): void => {
      group?.add(property, easing, start, end, from, to);
    };
    const pair = (property: StoryProperty, index: number, convert = (v: number) => v): void => {
      const from = parseFloat32(field(parts, index));
      const to = parts.length > index + 1 ? parseFloat32(field(parts, index + 1)) : from;
      add(property, [convert(from)], [convert(to)]);
    };
    switch (type) {
      case 'F':
        pair('alpha', 4);
        return;
      case 'S':
        pair('scale', 4);
        return;
      case 'V': {
        const startX = parseFloat32(field(parts, 4));
        const startY = parseFloat32(field(parts, 5));
        const endX = parts.length > 6 ? parseFloat32(field(parts, 6)) : startX;
        const endY = parts.length > 7 ? parseFloat32(field(parts, 7)) : startY;
        add('vectorScale', [startX, startY], [endX, endY]);
        return;
      }
      case 'R':
        pair('rotation', 4, radiansToDegrees32);
        return;
      case 'M': {
        const startX = parseFloat32(field(parts, 4));
        const startY = parseFloat32(field(parts, 5));
        const endX = parts.length > 6 ? parseFloat32(field(parts, 6)) : startX;
        const endY = parts.length > 7 ? parseFloat32(field(parts, 7)) : startY;
        add('x', [startX], [endX]);
        add('y', [startY], [endY]);
        return;
      }
      case 'MX':
        pair('x', 4);
        return;
      case 'MY':
        pair('y', 4);
        return;
      case 'C': {
        const from = [4, 5, 6].map((i) => f32(parseFloat32(field(parts, i)) / 255));
        const to = [7, 8, 9].map((i, k) =>
          parts.length > i ? f32(parseFloat32(field(parts, i)) / 255) : from[k]!,
        );
        add('colour', from, to);
        return;
      }
      case 'P': {
        const kind = field(parts, 4);
        const permanent = start === end ? 1 : 0;
        if (kind === 'A') add('blend', [1], [permanent]);
        else if (kind === 'H') add('flipH', [1], [permanent]);
        else if (kind === 'V') add('flipV', [1], [permanent]);
        return;
      }
      default:
        throw new FieldError(`unknown command: ${type}`);
    }
  }

  finish(): Storyboard {
    const layers: StoryboardLayer[] = [];
    const objects: StoryboardObject[] = [];
    const finished = new Map<LayerDraft, StoryboardElement[]>();
    const byDepth = [...this.layers.values()].sort((a, b) => b.depth - a.depth);
    let order = 0;
    for (const layer of byDepth) {
      const elements: StoryboardElement[] = [];
      for (const draft of layer.elements) {
        if ('draft' in draft) {
          const object = packObject(draft, order);
          if (object.drawable) {
            order++;
            objects.push(object);
          }
          elements.push(object);
        } else {
          elements.push(draft);
        }
      }
      finished.set(layer, elements);
    }
    for (const layer of this.layers.values()) {
      layers.push({
        name: layer.name,
        depth: layer.depth,
        masking: layer.masking,
        visibleWhenPassing: layer.visibleWhenPassing,
        visibleWhenFailing: layer.visibleWhenFailing,
        elements: finished.get(layer)!,
      });
    }
    const drawOrder = [...layers].sort((a, b) => b.depth - a.depth);

    let earliest: number | null = null;
    let latest: number | null = null;
    for (const layer of layers) {
      for (const element of layer.elements) {
        if (element.kind === 'video') continue;
        const start = element.kind === 'sample' ? element.time : element.startTime;
        const end = element.kind === 'sample' ? element.time : element.endTime;
        if (earliest === null || start < earliest) earliest = start;
        if (latest === null || end > latest) latest = end;
      }
    }
    return {
      layers,
      drawOrder,
      formatVersion: this.formatVersion,
      widescreen: this.widescreen,
      useSkinSprites: this.useSkinSprites,
      objects,
      hasVisuals: objects.some((object) => object.kind !== 'video'),
      earliestEventTime: earliest,
      latestEventTime: latest,
    };
  }
}

function packObject(draft: ObjectDraft, order: number): StoryboardObject {
  const main: CommandGroup = draft.main.pack();
  const loops: LoopGroup[] = draft.loops.map((loop) =>
    loop.builder.packLoop(loop.loopStart, loop.totalIterations),
  );
  const triggers: TriggerGroup[] = draft.triggers.map((trigger) =>
    trigger.builder.packTrigger(trigger.name, trigger.start, trigger.end, trigger.groupNumber),
  );
  const drawable =
    draft.kind === 'video' || main.hasCommands || loops.some((loop) => loop.hasCommands);
  const lifetime = objectLifetime(main, loops);
  return {
    kind: draft.kind,
    layer: draft.layer,
    source: draft.source,
    path: draft.path,
    origin: draft.origin,
    x: draft.x,
    y: draft.y,
    frames: draft.frames,
    main,
    loops,
    triggers,
    drawable,
    // A video starts where its event says; the fades it has are its own.
    startTime: draft.videoOffset ?? lifetime.startTime,
    endTime: lifetime.endTime,
    endTimeForDisplay: lifetime.endTimeForDisplay,
    earliestTransformTime: lifetime.earliestTransformTime,
    order: drawable ? order : -1,
  };
}

/** The version a `.osu` or `.osb` says it is in its first line, or the newest. */
function versionOf(text: string): number {
  for (const raw of splitLines(text)) {
    const line = raw.trim();
    if (line === '') continue;
    if (!line.startsWith('osu file format v')) return LATEST_VERSION;
    const version = Number.parseInt(line.slice(line.lastIndexOf('v') + 1), 10);
    return Number.isNaN(version) ? LATEST_VERSION : version;
  }
  return LATEST_VERSION;
}

/**
 * Decodes the storyboard of a beatmap from the text of its `.osu` (null for none) and of the
 * `.osb` of its set (the file `Artist - Title (Creator).osb`; omitted or null for none). The
 * objects of the `.osu` come first in each layer and are drawn under those of the `.osb`.
 */
export function decodeStoryboard(osu: string | null, osb?: string | null): Storyboard {
  const reader = new StoryboardReader();
  const primary = osu ?? osb ?? null;
  if (primary !== null) reader.setFormatVersion(versionOf(primary));
  if (osu !== null) reader.read(osu, true);
  if (osb !== undefined && osb !== null) reader.read(osb, osu === null);
  return reader.finish();
}
