/**
 * What a person can change about a clip, as data: the catalogue the clip-independence checks are
 * made from. Every setting a clip has is stored on that clip, so an edit made to one clip must
 * leave every other clip, the thumbnail and what the project shares (the replay, the canvas, the
 * master bus…) exactly as they were. A test applies each property of the catalogue to one clip and
 * compares everything else before and after; the end-to-end test checks that every control of the
 * inspector is in the catalogue and every property of a clip has a control.
 *
 * The properties are listed from the data the clips are made of, so that a style's new option, a
 * new built-in style or an installed style pack is covered without touching this module: the
 * options of a style come from its schema (`clipProperties(styles)`), the rest from the fields of
 * the clip kinds. {@link PROJECT_EDITS} lists the edits that are not made on a clip, each with the
 * reason it may stay on the project, or marked as a violation.
 */

import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { ELEMENT_TYPES } from '../styles/element-types.ts';
import type { ElementType } from '../styles/element-types.ts';
import { acceptsValue, defaultOptions } from '../styles/option-schema.ts';
import type { OptionSpec, OptionValue } from '../styles/option-schema.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { ANCHORS } from '../styles/reference-frame.ts';
import { FONT_IDS } from '../theme/theme.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import { clipDuration, REPLAY_ELEMENT_TYPES } from './clips.ts';
import { hasSpeed } from './clip-speed.ts';
import type {
  AudioClip,
  AudioTrack,
  ElementClip,
  GameStems,
  SceneClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { OTHER_ROWS_LOOK_KEY } from '../widgets/leaderboard-other-rows.ts';
import { BACKGROUND_LIMITS, FAIL_CLIP_LIMITS, MIN_CLIP_MS } from './limits.ts';
import type { TimelineEdit, TransformProperty } from './ops/timeline-edit.ts';

/**
 * What kind of clip a property belongs to: `background`, `playfield`, `fail`, a card
 * (`scene:playerCard`…), an element (`element:pp`…), or a sound (`gameplayAudio`, `song`, `media`).
 */
export type PropertyOwner =
  | 'background'
  | 'playfield'
  | 'fail'
  | `scene:${SceneKind}`
  | `element:${Exclude<ElementType, 'playfield'>}`
  | 'gameplayAudio'
  | 'song'
  | 'media';

/** Every owner there is, in a stable order. */
export const PROPERTY_OWNERS: readonly PropertyOwner[] = [
  'background',
  'playfield',
  'fail',
  ...SCENE_KINDS.map((scene): PropertyOwner => `scene:${scene}`),
  ...ELEMENT_TYPES.filter((type) => type !== 'playfield').map(
    (type): PropertyOwner => `element:${type as Exclude<ElementType, 'playfield'>}`,
  ),
  'gameplayAudio',
  'song',
  'media',
];

/** A clip of the time line, of either kind of track. */
export type AnyClip = VideoClip | AudioClip;

/** The owner of `clip`. */
export function ownerOf(clip: Readonly<AnyClip>): PropertyOwner {
  if (clip.kind === 'scene') return `scene:${clip.scene}`;
  if (clip.kind === 'element') return `element:${clip.type}`;
  return clip.kind;
}

/** What an edit of a property is aimed at: the clip, and the track it is on (a track's own values are edited through it). */
export interface PropertyTarget {
  readonly clip: Readonly<AnyClip>;
  readonly track: Readonly<VideoTrack | AudioTrack>;
}

/** One thing the inspector lets a person change about a clip. */
export interface ClipProperty {
  /** Names it in the catalogue, the known-violation list and the inspector's rows (`data-prop`). */
  readonly id: string;
  /**
   * The `data-prop` of the inspector's row that changes it, when that is not `id` (keyframes live
   * in the row of their property); null when the inspector has no row for it.
   */
  readonly row: string | null;
  /** The kinds of clips that have it. */
  readonly owners: readonly PropertyOwner[];
  /** Whether `clip` has it now (an option of the style it is drawn in; a point on a volume line). */
  applies(clip: Readonly<AnyClip>, styles: StyleRegistry): boolean;
  /** Values to set, each different from the clip's own and accepted by the edit. */
  samples(clip: Readonly<AnyClip>, styles: StyleRegistry): unknown[];
  /** The edit that sets `value` on the clip, as the inspector does it (the clip alone, never its link). */
  edit(target: PropertyTarget, value: unknown): TimelineEdit;
}

// ---- Values ---------------------------------------------------------------------------------

/** A file's hash that no file has: the value of a file option in a sample. */
const SAMPLE_FILE = 'a'.repeat(64);

/** The last value of a number option on its step that is not above its maximum. */
function lastStep(spec: Extract<OptionSpec, { kind: 'number' }>): number {
  const steps = Math.floor((spec.max - spec.min) / spec.step + 1e-9);
  return Math.round((spec.min + steps * spec.step) * 1e6) / 1e6;
}

/** Values of `spec` other than `current` that it accepts: the ones a person might pick. */
function optionSamples(spec: OptionSpec, current: OptionValue): OptionValue[] {
  let candidates: OptionValue[];
  switch (spec.kind) {
    case 'number':
      candidates = [spec.min, lastStep(spec), spec.min + spec.step];
      break;
    case 'enum':
      candidates = spec.choices.map((choice) => choice.value);
      break;
    case 'boolean':
      candidates = [!(current as boolean)];
      break;
    case 'colour':
      candidates = ['#12ab34', 'accent', 'text', 'muted', 'surface'];
      break;
    case 'text':
      // `HR` is also a text a mods filter reads as a combination.
      candidates = ['Sample text', 'Rank {rank}', 'HR'];
      break;
    case 'template':
      candidates = ['{player} #{rank}', 'Sample text'];
      break;
    case 'font':
      candidates = [...FONT_IDS];
      break;
    case 'packFont':
      candidates = [...FONT_IDS, ...spec.packFonts];
      break;
    case 'image':
      candidates = [...spec.choices];
      break;
    case 'asset':
      candidates = [SAMPLE_FILE];
      break;
  }
  const kept = candidates.filter((value) => value !== current && acceptsValue(spec, value));
  // A few of a long list are enough: the first, the middle and the last.
  return kept.length <= 3
    ? kept
    : [kept[0]!, kept[Math.floor(kept.length / 2)]!, kept[kept.length - 1]!];
}

/** The option values a styled clip is drawn with: what it stores over its style's defaults. */
function optionValues(clip: Readonly<ElementClip | SceneClip>, styles: StyleRegistry) {
  const style = styles.get(clip.styleId);
  return { style, values: { ...(style ? defaultOptions(style.options) : {}), ...clip.options } };
}

/** The styled clip's style schema entry for `key`, with the value the clip has for it. */
function optionOf(
  clip: Readonly<AnyClip>,
  styles: StyleRegistry,
  key: string,
): { spec: OptionSpec; value: OptionValue } | null {
  if (clip.kind !== 'element' && clip.kind !== 'scene') return null;
  const { style, values } = optionValues(clip, styles);
  const spec = style?.options.find((entry) => entry.key === key);
  return spec === undefined ? null : { spec, value: values[key]! };
}

const isVideo = (clip: Readonly<AnyClip>): clip is VideoClip =>
  clip.kind === 'background' ||
  clip.kind === 'playfield' ||
  clip.kind === 'scene' ||
  clip.kind === 'fail' ||
  clip.kind === 'element';

const isAudio = (clip: Readonly<AnyClip>): clip is AudioClip => !isVideo(clip);

/** The video owners (every one) and the sound owners. */
const VIDEO_OWNERS = PROPERTY_OWNERS.filter(
  (owner) => owner !== 'gameplayAudio' && owner !== 'song' && owner !== 'media',
);
const AUDIO_OWNERS: readonly PropertyOwner[] = ['gameplayAudio', 'song', 'media'];
const STYLED_OWNERS = PROPERTY_OWNERS.filter(
  (owner) => owner.startsWith('scene:') || owner.startsWith('element:'),
);

// ---- The fixed properties -----------------------------------------------------------------

interface Fixed {
  id: string;
  row?: string | null;
  owners: readonly PropertyOwner[];
  applies?: (clip: Readonly<AnyClip>, styles: StyleRegistry) => boolean;
  samples: (clip: Readonly<AnyClip>, styles: StyleRegistry) => unknown[];
  edit: ClipProperty['edit'];
}

function fixed(entry: Fixed): ClipProperty {
  return {
    id: entry.id,
    row: entry.row === undefined ? entry.id : entry.row,
    owners: entry.owners,
    applies: entry.applies ?? (() => true),
    samples: entry.samples,
    edit: entry.edit,
  };
}

const setClip = (
  target: PropertyTarget,
  patch: Extract<TimelineEdit, { op: 'setClip' }>['patch'],
): TimelineEdit => ({ op: 'setClip', clip: target.clip.id, patch, alone: true });

/** One frame at 60 fps, ms: the step into a clip that is surely inside it. */
const FRAME_MS = 1000 / 60;

/** A quarter of the clip: a fade that fits beside the other. */
const quarter = (clip: Readonly<AnyClip>): number => Math.round(clipDuration(clip, 1) / 4);

const TRANSFORMS: readonly { property: TransformProperty; sample: unknown }[] = [
  { property: 'position', sample: [12, 34] },
  { property: 'scale', sample: 1.25 },
  { property: 'rotation', sample: 15 },
  { property: 'opacity', sample: 0.5 },
  { property: 'crop', sample: [0.1, 0.1, 0.1, 0.1] },
];

/** The transform property of `clip` that has keyframes, with the id of its first key; null when none has. */
function firstKeyed(
  clip: Readonly<AnyClip>,
): { property: TransformProperty; key: string; at: number } | null {
  if (!('transform' in clip)) return null;
  for (const { property } of TRANSFORMS) {
    const first = clip.transform[property].keys[0];
    if (first !== undefined) return { property, key: first.id, at: first.at };
  }
  return null;
}

/** The first sample of `property`'s value: what a key can be set to. */
const sampleOf = (property: TransformProperty): unknown =>
  TRANSFORMS.find((entry) => entry.property === property)!.sample;

function keyframeProperties(): ClipProperty[] {
  const keyed = (clip: Readonly<AnyClip>) => firstKeyed(clip) !== null;
  return [
    fixed({
      id: 'keyframe:move',
      row: null,
      owners: VIDEO_OWNERS,
      applies: keyed,
      samples: (clip) => [{ ...firstKeyed(clip)!, to: firstKeyed(clip)!.at + 150 }],
      edit: (target, value) => {
        const { property, key, to } = value as {
          property: TransformProperty;
          key: string;
          to: number;
        };
        return {
          op: 'keyframe',
          clip: target.clip.id,
          property,
          action: { kind: 'move', key, at: to },
        };
      },
    }),
    fixed({
      id: 'keyframe:value',
      row: null,
      owners: VIDEO_OWNERS,
      applies: keyed,
      samples: (clip) => [{ ...firstKeyed(clip)!, value: sampleOf(firstKeyed(clip)!.property) }],
      edit: (target, value) => {
        const {
          property,
          key,
          value: next,
        } = value as {
          property: TransformProperty;
          key: string;
          value: unknown;
        };
        return {
          op: 'keyframe',
          clip: target.clip.id,
          property,
          action: { kind: 'setValue', key, value: next },
        };
      },
    }),
    // The curve to the next key is shaped in the inspector's curve editor.
    fixed({
      id: 'keyframe:curve',
      owners: VIDEO_OWNERS,
      applies: keyed,
      samples: (clip) => [{ ...firstKeyed(clip)!, curve: [0.42, 0, 0.58, 1] }],
      edit: (target, value) => {
        const { property, key, curve } = value as {
          property: TransformProperty;
          key: string;
          curve: [number, number, number, number];
        };
        return {
          op: 'keyframe',
          clip: target.clip.id,
          property,
          action: { kind: 'setCurve', key, curve },
        };
      },
    }),
    fixed({
      id: 'keyframe:remove',
      row: null,
      owners: VIDEO_OWNERS,
      applies: keyed,
      samples: (clip) => [firstKeyed(clip)!],
      edit: (target, value) => {
        const { property, key } = value as { property: TransformProperty; key: string };
        return {
          op: 'keyframe',
          clip: target.clip.id,
          property,
          action: { kind: 'remove', key },
        };
      },
    }),
  ];
}

function transformProperties(): ClipProperty[] {
  return TRANSFORMS.flatMap(({ property, sample }) => [
    fixed({
      id: property,
      owners: VIDEO_OWNERS,
      samples: () => [sample],
      // A property with keyframes is set at a time (a frame into the clip, which is on the grid
      // whatever the clip's start is), which writes the key there.
      edit: (target, value) => ({
        op: 'setProperty',
        clip: target.clip.id,
        property,
        at:
          (target.clip as VideoClip).transform[property].keys.length > 0
            ? target.clip.start + FRAME_MS
            : null,
        value,
      }),
    }),
    fixed({
      id: `keyframe:${property}`,
      row: property,
      owners: VIDEO_OWNERS,
      samples: () => [{ at: 300 }],
      edit: (target, value) => ({
        op: 'keyframe',
        clip: target.clip.id,
        property,
        action: { kind: 'add', at: (value as { at: number }).at },
      }),
    }),
  ]).concat(keyframeProperties());
}

const STEM_KEYS: readonly { key: keyof GameStems }[] = [
  { key: 'musicDb' },
  { key: 'hitsoundsDb' },
  { key: 'effectsDb' },
];

function fixedProperties(): ClipProperty[] {
  return [
    fixed({
      id: 'enabled',
      owners: PROPERTY_OWNERS,
      samples: (clip) => [clip.disabled],
      edit: (target, value) => ({
        op: 'setEnabled',
        clips: [target.clip.id],
        enabled: value as boolean,
        alone: true,
      }),
    }),
    // Renamed on the time line, not in the inspector.
    fixed({
      id: 'name',
      row: null,
      owners: PROPERTY_OWNERS,
      samples: () => ['Renamed clip'],
      edit: (target, value) => setClip(target, { name: value as string }),
    }),
    fixed({
      id: 'fadeIn',
      owners: PROPERTY_OWNERS,
      samples: (clip) => [quarter(clip)],
      edit: (target, value) => setClip(target, { fadeInMs: value as number }),
    }),
    fixed({
      id: 'fadeOut',
      owners: PROPERTY_OWNERS,
      samples: (clip) => [quarter(clip)],
      edit: (target, value) => setClip(target, { fadeOutMs: value as number }),
    }),
    ...transformProperties(),
    fixed({
      id: 'size',
      owners: PROPERTY_OWNERS.filter((owner) => owner.startsWith('element:')),
      samples: () => [{ width: 400 }],
      edit: (target, value) => ({
        op: 'setSize',
        clip: target.clip.id,
        width: (value as { width: number }).width,
      }),
    }),
    fixed({
      id: 'anchor',
      owners: PROPERTY_OWNERS.filter((owner) => owner.startsWith('element:')),
      samples: (clip) => ANCHORS.filter((anchor) => anchor !== (clip as ElementClip).anchor),
      edit: (target, value) => ({
        op: 'setAnchor',
        clips: [target.clip.id],
        anchor: value as ElementClip['anchor'],
      }),
    }),
    fixed({
      id: 'source',
      owners: PROPERTY_OWNERS.filter((owner) =>
        REPLAY_ELEMENT_TYPES.some((type) => owner === `element:${type}`),
      ),
      samples: (clip) => [(clip as ElementClip).replay === null ? 'replay' : 'result'],
      edit: (target, value) => setClip(target, { source: value as 'replay' | 'result' }),
    }),
    fixed({
      id: 'speed',
      owners: ['element:video', 'media'],
      // A video that has no file yet plays nothing at a speed.
      applies: (clip) =>
        hasSpeed(clip) && (clip.kind !== 'element' || (clip.options.file ?? '') !== ''),
      samples: () => [2],
      edit: (target, value) => ({
        op: 'setClipSpeed',
        clips: [target.clip.id],
        speed: value as number,
        mode: 'chained',
        alone: true,
      }),
    }),
    fixed({
      id: 'keepPitch',
      owners: ['media'],
      samples: (clip) => [!(clip as Extract<AudioClip, { kind: 'media' }>).keepPitch],
      edit: (target, value) => ({
        op: 'setClipSpeed',
        clips: [target.clip.id],
        speed: (target.clip as Extract<AudioClip, { kind: 'media' }>).speed,
        mode: 'chained',
        keepPitch: value as boolean,
        alone: true,
      }),
    }),
    // A failure effect's and a background's length is a field of the inspector (a card's is only
    // dragged); the end moves in, so that the clip after it stays where it is.
    fixed({
      id: 'length',
      owners: ['fail', 'background'],
      samples: (clip) => {
        const least = clip.kind === 'fail' ? FAIL_CLIP_LIMITS.min : MIN_CLIP_MS;
        const length = clipDuration(clip, 1);
        return [clip.start + Math.max(least, Math.round(length * 0.75))];
      },
      edit: (target, value) => ({
        op: 'trim',
        clips: [target.clip.id],
        edge: 'end',
        to: value as number,
        alone: true,
      }),
    }),
    fixed({
      id: 'failStyle',
      owners: ['fail'],
      samples: (clip) => [(clip as { style: string }).style === 'classic' ? 'freeze' : 'classic'],
      edit: (target, value) => setClip(target, { style: value as 'classic' | 'freeze' }),
    }),
    fixed({
      id: 'dim',
      owners: ['background'],
      samples: (clip) =>
        [BACKGROUND_LIMITS.dim.min, 0.3].filter((value) => value !== (clip as { dim: number }).dim),
      edit: (target, value) => setClip(target, { dim: value as number }),
    }),
    fixed({
      id: 'blur',
      owners: ['background'],
      samples: (clip) =>
        [BACKGROUND_LIMITS.blur.min, 12].filter(
          (value) => value !== (clip as { blur: number }).blur,
        ),
      edit: (target, value) => setClip(target, { blur: value as number }),
    }),
    fixed({
      id: 'gain',
      owners: AUDIO_OWNERS,
      samples: () => [-6],
      edit: (target, value) => setClip(target, { gainDb: value as number }),
    }),
    fixed({
      id: 'loop',
      owners: ['media'],
      samples: (clip) => [!(clip as Extract<AudioClip, { kind: 'media' }>).loop],
      edit: (target, value) => setClip(target, { loop: value as boolean }),
    }),
    fixed({
      id: 'volumePoint',
      owners: AUDIO_OWNERS,
      applies: (clip) => isAudio(clip) && clip.volume.length > 0,
      samples: (clip) => [{ point: isAudio(clip) ? clip.volume[0]?.id : undefined, db: -3 }],
      edit: (target, value) => {
        const { point, db } = value as { point: string; db: number };
        const found = (target.clip as AudioClip).volume.find((entry) => entry.id === point);
        return {
          op: 'volumePoint',
          clip: target.clip.id,
          action: { kind: 'move', point, at: found?.at ?? 0, db },
        };
      },
    }),
    // Points are added on the time line, and removed with a button beside the row of the point.
    fixed({
      id: 'volumePoint:add',
      row: null,
      owners: AUDIO_OWNERS,
      applies: (clip) => isAudio(clip) && clip.volume.length > 0,
      samples: (clip) => [{ at: (isAudio(clip) ? (clip.volume[0]?.at ?? 0) : 0) + 500, db: -4 }],
      edit: (target, value) => ({
        op: 'volumePoint',
        clip: target.clip.id,
        action: { kind: 'add', ...(value as { at: number; db: number }) },
      }),
    }),
    fixed({
      id: 'volumePoint:remove',
      row: null,
      owners: AUDIO_OWNERS,
      applies: (clip) => isAudio(clip) && clip.volume.length > 0,
      samples: (clip) => [{ point: isAudio(clip) ? clip.volume[0]?.id : undefined }],
      edit: (target, value) => ({
        op: 'volumePoint',
        clip: target.clip.id,
        action: { kind: 'remove', point: (value as { point: string }).point },
      }),
    }),
    // The levels of the game's sound are the values of the track the clip is on.
    ...STEM_KEYS.map(({ key }) =>
      fixed({
        id: `stem:${key}`,
        owners: ['gameplayAudio'],
        samples: () => [-6],
        edit: (target, value) => ({
          op: 'setTrack',
          track: target.track.id,
          patch: {
            stems: { ...(target.track as AudioTrack).stems, [key]: value as number },
          },
        }),
      }),
    ),
    fixed({
      id: 'style',
      owners: STYLED_OWNERS,
      applies: (clip) => clip.kind === 'element' || clip.kind === 'scene',
      samples: (clip, styles) => {
        const type = clip.kind === 'scene' ? clip.scene : (clip as ElementClip).type;
        const styleId = (clip as ElementClip | SceneClip).styleId;
        return styles
          .stylesOf(type)
          .map((style) => style.id)
          .filter((id) => id !== styleId);
      },
      edit: (target, value) => ({
        op: 'setLook',
        clips: [target.clip.id],
        styleId: value as string,
      }),
    }),
  ];
}

/** The property of every option some style of the registry has, by the option's key. */
function optionProperties(styles: StyleRegistry): ClipProperty[] {
  const owners = new Map<string, Set<PropertyOwner>>();
  // Options the inspector draws no row for: a file is chosen by the clip's File row, and the way an
  // old Arc leaderboard dims its other rows is kept as stored, not offered.
  const rowless = new Set<string>([OTHER_ROWS_LOOK_KEY]);
  for (const style of styles.styles) {
    const owner: PropertyOwner | null = (SCENE_KINDS as readonly string[]).includes(style.type)
      ? (`scene:${style.type as SceneKind}` as const)
      : (ELEMENT_TYPES as readonly string[]).includes(style.type)
        ? (`element:${style.type as Exclude<ElementType, 'playfield'>}` as const)
        : null;
    if (owner === null) continue;
    for (const spec of style.options) {
      if (spec.kind === 'asset') rowless.add(spec.key);
      const set = owners.get(spec.key) ?? new Set<PropertyOwner>();
      set.add(owner);
      owners.set(spec.key, set);
    }
  }
  return [...owners].map(([key, ownerSet]) => ({
    id: `option:${key}`,
    row: rowless.has(key) ? null : `option:${key}`,
    owners: PROPERTY_OWNERS.filter((owner) => ownerSet.has(owner)),
    applies: (clip, registry) => optionOf(clip, registry, key) !== null,
    samples: (clip, registry) => {
      const found = optionOf(clip, registry, key);
      return found === null ? [] : optionSamples(found.spec, found.value);
    },
    edit: (target, value) => ({
      op: 'setLook',
      clips: [target.clip.id],
      option: { key, value: value as OptionValue },
    }),
  }));
}

/**
 * The properties of the clips of a time line drawn with `styles`: the fixed ones and one for each
 * option key that a style of the registry has.
 */
export function clipProperties(styles: StyleRegistry): ClipProperty[] {
  return [...fixedProperties(), ...optionProperties(styles)];
}

// ---- The thumbnail ---------------------------------------------------------------------------

/** One thing a person can change about the thumbnail's style, found in the schemas of its styles. */
export interface ThumbnailProperty {
  readonly id: string;
  /** Whether the thumbnail has it now (an option of the style it is drawn in). */
  applies(design: Readonly<ThumbnailDesign>, styles: StyleRegistry): boolean;
  /** Values to set, each different from the design's own. */
  samples(design: Readonly<ThumbnailDesign>, styles: StyleRegistry): unknown[];
  /** The design with `value` set. */
  edit(design: Readonly<ThumbnailDesign>, value: unknown, styles: StyleRegistry): ThumbnailDesign;
}

/**
 * The properties of the thumbnail's style: whether it is shown, the style itself, and one for each
 * option key some thumbnail style of the registry has. Its layers are edited as a whole (see
 * `PROJECT_EDITS`).
 */
export function thumbnailProperties(styles: StyleRegistry): ThumbnailProperty[] {
  const keys = new Set<string>();
  for (const style of styles.stylesOf('thumbnail')) {
    for (const spec of style.options) keys.add(spec.key);
  }
  const optionSpecOf = (design: Readonly<ThumbnailDesign>, registry: StyleRegistry, key: string) =>
    registry.get(design.styleId)?.options.find((entry) => entry.key === key);
  return [
    {
      id: 'thumbnail:styleHidden',
      applies: () => true,
      samples: (design) => [!design.styleHidden],
      edit: (design, value) => ({ ...design, styleHidden: value as boolean }),
    },
    {
      id: 'thumbnail:style',
      applies: () => true,
      samples: (design, registry) =>
        registry
          .stylesOf('thumbnail')
          .map((style) => style.id)
          .filter((id) => id !== design.styleId),
      edit: (design, value, registry) => ({
        ...design,
        styleId: value as string,
        options: defaultOptions(registry.get(value as string)!.options),
      }),
    },
    ...[...keys].map((key): ThumbnailProperty => ({
      id: `thumbnail:option:${key}`,
      applies: (design, registry) => optionSpecOf(design, registry, key) !== undefined,
      samples: (design, registry) => {
        const spec = optionSpecOf(design, registry, key)!;
        return optionSamples(spec, design.options[key] ?? spec.default);
      },
      edit: (design, value) => ({
        ...design,
        options: { ...design.options, [key]: value as OptionValue },
      }),
    })),
  ];
}

// ---- Edits that are not made on a clip ----------------------------------------------------

/** Where a person makes an edit that is not made on a clip. */
export type ProjectSurface =
  | 'project panel'
  | 'track panel'
  | 'transition panel'
  | 'mixer'
  | 'thumbnail'
  | 'top bar'
  | 'play screen'
  | 'settings'
  | 'clip panel'
  | 'layout presets';

/**
 * Why an edit may stay on the project: the replay's source, the output's canvas, the master bus, a
 * switch of a track (it holds clips, it draws nothing), the project's text and lists, the
 * transition on its own cut, or the thumbnail's own layers.
 */
export type ProjectEditCategory =
  | 'replay source'
  | 'canvas and output'
  | 'master bus'
  | 'track container'
  | 'transition of its own cut'
  | 'link between its own clips'
  | 'thumbnail layers'
  | 'youtube text'
  | 'layout preset';

/** An edit that is not made on a clip. */
export interface ProjectEdit {
  /** The `data-prop` of its row when the inspector has one. */
  readonly id: string;
  readonly surface: ProjectSurface;
  /** Why it may be on the project, or `violation`: a setting that every clip shares. */
  readonly category: ProjectEditCategory | 'violation';
  /** What it changes, for a failure message. */
  readonly what: string;
}

export const PROJECT_EDITS: readonly ProjectEdit[] = [
  {
    id: 'project:skin',
    surface: 'project panel',
    category: 'violation',
    what: 'the skin of every playfield',
  },
  {
    id: 'project:cursorSize',
    surface: 'project panel',
    category: 'violation',
    what: 'the cursor size of every playfield',
  },
  {
    id: 'project:automaticCursorSize',
    surface: 'project panel',
    category: 'violation',
    what: 'whether the cursor follows the circle size, in every playfield',
  },
  {
    id: 'project:hideHit300',
    surface: 'project panel',
    category: 'violation',
    what: 'whether 300s are drawn, in every playfield',
  },
  {
    id: 'project:skipIntro',
    surface: 'project panel',
    category: 'replay source',
    what: 'where the replay starts',
  },
  {
    id: 'project:ignoreBeatmapSkin',
    surface: 'project panel',
    category: 'violation',
    what: 'the beatmap skin, in every playfield',
  },
  {
    id: 'project:ignoreBeatmapColours',
    surface: 'project panel',
    category: 'violation',
    what: 'the beatmap colours, in every playfield',
  },
  {
    id: 'project:ignoreBeatmapHitsounds',
    surface: 'project panel',
    category: 'violation',
    what: 'the hit sounds of every game sound clip',
  },
  {
    id: 'link:fadesLinked',
    surface: 'clip panel',
    category: 'link between its own clips',
    what: 'whether the fades of the clips of a link follow each other',
  },
  {
    id: 'track:name',
    surface: 'track panel',
    category: 'track container',
    what: 'the name of a track',
  },
  {
    id: 'track:locked',
    surface: 'track panel',
    category: 'track container',
    what: 'whether a track can be edited',
  },
  {
    id: 'track:disabled',
    surface: 'track panel',
    category: 'track container',
    what: 'whether a track is drawn',
  },
  {
    id: 'track:muted',
    surface: 'track panel',
    category: 'track container',
    what: 'whether a track is heard',
  },
  {
    id: 'track:volume',
    surface: 'track panel',
    category: 'track container',
    what: 'the fader of a track',
  },
  {
    id: 'transition:kind',
    surface: 'transition panel',
    category: 'transition of its own cut',
    what: 'the kind of one transition',
  },
  {
    id: 'transition:duration',
    surface: 'transition panel',
    category: 'transition of its own cut',
    what: 'the length of one transition',
  },
  {
    id: 'transition:align',
    surface: 'transition panel',
    category: 'transition of its own cut',
    what: 'where one transition lies on its cut',
  },
  {
    id: 'mixer:master',
    surface: 'mixer',
    category: 'master bus',
    what: 'the volume and the loudness of the whole mix',
  },
  {
    id: 'mixer:stems',
    surface: 'mixer',
    category: 'violation',
    what: 'the levels of the game sound, kept on the track',
  },
  {
    id: 'thumbnail:accent',
    surface: 'thumbnail',
    category: 'violation',
    what: 'the accent of the component theme, kept by the project',
  },
  {
    id: 'thumbnail:layers',
    surface: 'thumbnail',
    category: 'thumbnail layers',
    what: "the thumbnail's own style and layers",
  },
  {
    id: 'thumbnail:youtube',
    surface: 'thumbnail',
    category: 'youtube text',
    what: 'the YouTube title and description',
  },
  {
    id: 'topbar:skin',
    surface: 'top bar',
    category: 'violation',
    what: 'the skin of every playfield',
  },
  {
    id: 'play:autoMods',
    surface: 'play screen',
    category: 'violation',
    what: 'the mods Auto plays with, kept in the settings',
  },
  {
    id: 'play:autoCursor',
    surface: 'play screen',
    category: 'violation',
    what: 'the cursor Auto plays with, kept in the settings',
  },
  {
    id: 'settings:exportAccent',
    surface: 'settings',
    category: 'violation',
    what: 'the accent of the classic theme of every project that has no theme of its own',
  },
  {
    id: 'layoutPreset:apply',
    surface: 'layout presets',
    category: 'layout preset',
    what: 'copies a layout preset over the clips it names',
  },
];
