/**
 * Reads the storyboard of a beatmap: the `[Events]` of its `.osu` and then the `.osb` of its set,
 * as osu!lazer's `LegacyStoryboardDecoder` does (MIT license; see THIRD_PARTY_NOTICES.md): the
 * variables are plain text substitutions, a line that cannot be read is skipped, and the commands
 * under a sprite belong to it by how far they are indented.
 */

import { isVideoFile } from '../beatmap/parser.ts';
import { trimBothOf } from '../text.ts';
import { GroupBuilder, ListStore, NumberTally } from './command-list.ts';
import { Fields } from './fields.ts';
import { objectLifetime } from './lifetime.ts';
import { Finder, firstLineStart, isWhite, lineEndOf, nextLineStart, within } from './lines.ts';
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

/** The most characters an event line has once its variables are put in; a longer one is skipped. */
const MAX_EXPANDED_LINE = 4096;
/**
 * How much putting variables in may take over a whole storyboard, in characters (see
 * `withVariables`). The lines with variables after that are skipped.
 */
const MAX_VARIABLE_WORK = 100_000_000;
/** What trying one variable, and each place it is put in at, takes besides the characters of the line. */
const VARIABLE_STEP = 16;

const SPACE = 32;
const SLASH = 47;
const OPEN_BRACKET = 91;
const CLOSE_BRACKET = 93;
const UNDERSCORE = 95;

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
  return trimBothOf(path.replaceAll('\\\\', '\\'), /"/).replaceAll('\\', '/');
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
  private variableWork = 0;
  /** The depth the next layer that is not one of the six goes in: in front of the foreground. */
  private minimumLayerDepth = 0;
  private widescreen = false;
  private useSkinSprites = false;
  private formatVersion = LATEST_VERSION;

  /** The sprite the lines under it belong to, and the group of commands they are added to. */
  private current: ObjectDraft | null = null;
  private group: GroupBuilder | null = null;

  /** The fields of the line being read, and the start and end values of its command. */
  private readonly fields = new Fields();
  private readonly values = new Float64Array(6);
  /** How many numbers the command lists of every object hold, packed in one store at the end. */
  private readonly tally = new NumberTally();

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

  /**
   * Reads one file; `primary` is the `.osu`, the other is the `.osb` of the set. The lines are
   * found in place, as `splitLines` would split them (a leading BOM dropped, then at CRLF, LF or
   * CR), and a line is cut to a string only when it is not a command, the common case.
   */
  read(text: string, primary: boolean): void {
    const source: StoryboardSource = primary ? 'beatmap' : 'shared';
    const length = text.length;
    let section = 'General';
    const lineFeeds = new Finder(text, '\n');
    const carriageReturns = new Finder(text, '\r');
    const comments = new Finder(text, '//');
    const dollars = new Finder(text, '$');
    let lineStart = firstLineStart(text);
    while (lineStart <= length) {
      const start = lineStart;
      const lineFeed = lineFeeds.next(start);
      const carriageReturn = carriageReturns.next(start);
      let lineEnd = length;
      if (lineFeed >= 0) lineEnd = lineFeed;
      if (carriageReturn >= 0 && carriageReturn < lineEnd) lineEnd = carriageReturn;
      lineStart = nextLineStart(text, lineEnd);

      // A blank line and one that starts with `//` (after white space) are skipped.
      let first = start;
      while (first < lineEnd && isWhite(text.charCodeAt(first))) first++;
      if (first === lineEnd) continue;
      if (
        first + 1 < lineEnd &&
        text.charCodeAt(first) === SLASH &&
        text.charCodeAt(first + 1) === SLASH
      ) {
        continue;
      }
      let end = lineEnd;
      if (section !== 'Metadata') {
        // A comment is cut off from a `//` that is not at the very start.
        if (within(comments, start, lineEnd)) {
          const comment = comments.next(start);
          if (comment > start) end = comment;
        }
      }
      while (end > start && isWhite(text.charCodeAt(end - 1))) end--;
      if (text.charCodeAt(start) === OPEN_BRACKET && text.charCodeAt(end - 1) === CLOSE_BRACKET) {
        const trimmed = text.slice(start + 1, end - 1).trim();
        // A section that is not known is read like the first one, as osu!lazer does; a number is
        // a section too, whether it is one of the twelve or not.
        if (SECTIONS.includes(trimmed)) section = trimmed;
        else if (/^[+-]?\d+$/.test(trimmed)) section = SECTIONS[Number(trimmed)] ?? 'Other';
        else section = 'General';
        continue;
      }
      try {
        if (section === 'General') this.general(text.slice(start, end));
        else if (section === 'Events') {
          this.event(text, start, end, source, within(dollars, start, end));
        } else if (section === 'Variables') this.variable(text.slice(start, end));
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

  /** Each variable is put in once, in the order they were declared; null for a line to skip. */
  private withVariables(line: string): string | null {
    if (line.length > MAX_EXPANDED_LINE) return null;
    let result = line;
    for (const [name, value] of this.variables) {
      if (name === '') throw new FieldError('empty variable name');
      if (this.variableWork > MAX_VARIABLE_WORK) return null;
      this.variableWork += result.length + VARIABLE_STEP;
      // Same output as `replaceAll`, several times faster when most variables are absent.
      if (!result.includes(name)) continue;
      const pieces = result.split(name);
      const added = (pieces.length - 1) * (value.length - name.length);
      if (result.length + added > MAX_EXPANDED_LINE) return null;
      result = pieces.join(value);
      this.variableWork += result.length + pieces.length * VARIABLE_STEP;
    }
    return result;
  }

  /** Reads the event line from `start` to `end` of `text`, which has a `$` in it or not. */
  private event(
    text: string,
    start: number,
    end: number,
    source: StoryboardSource,
    hasDollar: boolean,
  ): void {
    let line = text;
    let from = start;
    let to = end;
    if (hasDollar) {
      const written = text.slice(start, end);
      // Its indentation alone is skipped as a line that cannot be read is: after a declaration
      // left out, the commands under it belong to no object.
      line = this.withVariables(written) ?? /^[ _]*/.exec(written)![0];
      from = 0;
      to = line.length;
    }
    let depth = from;
    while (depth < to) {
      const code = line.charCodeAt(depth);
      if (code !== SPACE && code !== UNDERSCORE) break;
      depth++;
    }
    const fields = this.fields;
    fields.read(line, depth, to);
    if (depth === from) {
      this.current = null;
      this.declaration(fields.strings(), source);
    } else {
      if (depth - from < 2) this.group = this.current?.main ?? null;
      this.command(fields);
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
      main: new GroupBuilder(this.tally),
      loops: [],
      triggers: [],
    };
  }

  private command(fields: Fields): void {
    const type = fields.string(0);
    const object = this.current;
    if (type === 'T') {
      const name = fields.string(1);
      const start = fields.count > 2 ? fields.double(2) : -Number.MAX_VALUE;
      const end = fields.count > 3 ? fields.double(3) : Number.MAX_VALUE;
      // The number is negated, as osu!stable does.
      const groupNumber = fields.count > 4 ? -fields.int32(4) : 0;
      if (object === null) {
        this.group = null;
        return;
      }
      const builder = new GroupBuilder(this.tally);
      object.triggers.push({ builder, name, start, end, groupNumber });
      this.group = builder;
      return;
    }
    if (type === 'L') {
      const start = fields.double(1);
      const count = fields.int32(2);
      if (object === null) {
        this.group = null;
        return;
      }
      // Zero and one pass are both one pass.
      const builder = new GroupBuilder(this.tally, start);
      object.loops.push({ builder, loopStart: start, totalIterations: Math.max(0, count - 1) + 1 });
      this.group = builder;
      return;
    }

    if (fields.isEmpty(3)) fields.copy(3, 2);
    const easing = fields.int32(1);
    const start = fields.double(2);
    const end = fields.double(3);
    const group = this.group;
    // The start values and then the end values of the command.
    const values = this.values;
    const count = fields.count;
    switch (type) {
      case 'F':
        this.single('alpha', easing, start, end);
        return;
      case 'S':
        this.single('scale', easing, start, end);
        return;
      case 'R':
        this.single('rotation', easing, start, end, true);
        return;
      case 'MX':
        this.single('x', easing, start, end);
        return;
      case 'MY':
        this.single('y', easing, start, end);
        return;
      case 'V':
      case 'M': {
        const startX = fields.float32(4);
        const startY = fields.float32(5);
        const endX = count > 6 ? fields.float32(6) : startX;
        const endY = count > 7 ? fields.float32(7) : startY;
        if (type === 'V') {
          values[0] = startX;
          values[1] = startY;
          values[2] = endX;
          values[3] = endY;
          group?.add('vectorScale', easing, start, end, values);
          return;
        }
        values[0] = startX;
        values[1] = endX;
        group?.add('x', easing, start, end, values);
        values[0] = startY;
        values[1] = endY;
        group?.add('y', easing, start, end, values);
        return;
      }
      case 'C': {
        for (let i = 0; i < 3; i++) values[i] = f32(fields.float32(4 + i) / 255);
        for (let i = 0; i < 3; i++) {
          values[3 + i] = count > 7 + i ? f32(fields.float32(7 + i) / 255) : values[i]!;
        }
        group?.add('colour', easing, start, end, values);
        return;
      }
      case 'P': {
        const kind = fields.string(4);
        values[0] = 1;
        values[1] = start === end ? 1 : 0;
        if (kind === 'A') group?.add('blend', easing, start, end, values);
        else if (kind === 'H') group?.add('flipH', easing, start, end, values);
        else if (kind === 'V') group?.add('flipV', easing, start, end, values);
        return;
      }
      default:
        throw new FieldError(`unknown command: ${type}`);
    }
  }

  /** A command of one number: field 4 is its start value, and field 5, if there is one, its end. */
  private single(
    property: StoryProperty,
    easing: number,
    start: number,
    end: number,
    rotation = false,
  ): void {
    const fields = this.fields;
    let from = fields.float32(4);
    let to = fields.count > 5 ? fields.float32(5) : from;
    if (rotation) {
      from = radiansToDegrees32(from);
      to = radiansToDegrees32(to);
    }
    this.values[0] = from;
    this.values[1] = to;
    this.group?.add(property, easing, start, end, this.values);
  }

  finish(): Storyboard {
    const layers: StoryboardLayer[] = [];
    const objects: StoryboardObject[] = [];
    const finished = new Map<LayerDraft, StoryboardElement[]>();
    const byDepth = [...this.layers.values()].sort((a, b) => b.depth - a.depth);
    const store = new ListStore(this.tally.total);
    let order = 0;
    for (const layer of byDepth) {
      const elements: StoryboardElement[] = [];
      for (const draft of layer.elements) {
        if ('draft' in draft) {
          const object = packObject(draft, order, store);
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

function packObject(draft: ObjectDraft, order: number, store: ListStore): StoryboardObject {
  const main: CommandGroup = draft.main.pack(store);
  const loops: LoopGroup[] = draft.loops.map((loop) =>
    loop.builder.packLoop(store, loop.loopStart, loop.totalIterations),
  );
  const triggers: TriggerGroup[] = draft.triggers.map((trigger) =>
    trigger.builder.packTrigger(
      store,
      trigger.name,
      trigger.start,
      trigger.end,
      trigger.groupNumber,
    ),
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
  // The lines are walked as in `read`, so that only the first that is not blank is cut out.
  let start = firstLineStart(text);
  while (start <= text.length) {
    const end = lineEndOf(text, start);
    const line = text.slice(start, end).trim();
    start = nextLineStart(text, end);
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
