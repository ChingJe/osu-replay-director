// What the tests of following a look share (core and web): draft styles for the places of a made-up folder, a
// version of its `layout.json` and the layout preset parts it makes, and a project drawn in it.
import type { PlayFacts } from '../packages/core/src/edit/play-facts.ts';
import { SCENE_KINDS } from '../packages/core/src/scene-kinds.ts';
import type { SceneKind } from '../packages/core/src/scene-kinds.ts';
import type { SceneChoice } from '../packages/core/src/style-packs/scene-styles.ts';
import { validateStylePack } from '../packages/core/src/style-packs/validate.ts';
import { packStyleDefinition } from '../packages/core/src/style-packs/pack-style.ts';
import { BUILTIN_STYLES } from '../packages/core/src/style-packs/builtin-styles.ts';
import { builtinSceneLooks } from '../packages/core/src/style-packs/scene-styles.ts';
import { registryWithPacks } from '../packages/core/src/styles/registry.ts';
import type { StyleRegistry } from '../packages/core/src/styles/registry.ts';
import type { StylePlace } from '../packages/core/src/styles/reference-frame.ts';
import { lookFolderToPreset } from '../packages/core/src/style-folders/layout-convert.ts';
import type { FolderStyle } from '../packages/core/src/style-folders/layout-convert.ts';
import {
  STYLE_FOLDER_FORMAT,
  STYLE_FOLDER_FORMAT_VERSION,
} from '../packages/core/src/style-folders/layout-file.ts';
import type { LayoutFile } from '../packages/core/src/style-folders/layout-file.ts';
import type { LayoutPresetParts } from '../packages/core/src/layout-presets/layout-preset.ts';
import { CLASSIC_THEME } from '../packages/core/src/theme/theme.ts';
import type { ComponentTheme } from '../packages/core/src/theme/theme.ts';
import type {
  LookFollowInput,
  LookProject,
  PlaceVersions,
} from '../packages/core/src/edit/look-follow.ts';
import { placesOfTracks } from '../packages/core/src/edit/look-follow.ts';
import type { PlacedClip } from '../packages/core/src/edit/look-follow.ts';
import { buildEditTimeline } from '../packages/core/src/edit/build-timeline.ts';
import type { ThumbnailDesign } from '../packages/core/src/thumbnail/design.ts';
import { LONG_INTRO_RULES } from './long-intro-rules.ts';

/** A play from 1 s to 61 s at rate 1, no fail. */
const FACTS: PlayFacts = {
  play: { start: 1000, end: 61_000, failTime: null, clockRate: 1 },
  previewTime: 30_000,
  songLength: 120_000,
  appears: {},
};

export const PLACES = ['styles/combo', 'styles/pp', 'cards/results', 'thumbnail'] as const;
export type Place = (typeof PLACES)[number];
const TYPE_OF: Record<Place, 'combo' | 'pp' | 'results' | 'thumbnail'> = {
  'styles/combo': 'combo',
  'styles/pp': 'pp',
  'cards/results': 'results',
  thumbnail: 'thumbnail',
};

/** What a version of one place's style declares. */
export interface PlaceSpec {
  sizeDefault: number;
  sizeMax: number;
  /** Whether the version has a second option (`glow`, off by default); some versions lack it. */
  hasGlow: boolean;
  /** The natural width of the style's box. */
  box: number;
}

/** The values of a version's `layout.json`. */
export interface LayoutSpec {
  shape?: 'vertical';
  horizontalPicture?: true;
  playfield?: { x: number; y: number; width: number; height: number };
  accent: string;
  /** `size` of each place's options in the file; absent: the style's default. */
  sizes: Partial<Record<Place, number>>;
  /** The box of an element in the file; absent: the style's own place. */
  boxes: Partial<Record<'combo' | 'pp', { x: number; y: number; width: number; height: number }>>;
  /** How big an element is drawn (a vertical layout only). */
  scales?: Partial<Record<'combo' | 'pp', number>>;
  /** The accent an element's own theme changes, over the shared one. */
  accents: Partial<Record<Place, string>>;
  /** Elements the file leaves out (the folder still has their styles): the version has no track for them. */
  omit?: readonly ('combo' | 'pp')[];
}

export interface VersionSpec {
  places: Record<Place, PlaceSpec>;
  layout: LayoutSpec;
}

/** The id of the draft of `place` in version `n` of the folder `link`. */
export function draftId(link: string, place: Place, n: number): string {
  const hex = `${link}${PLACES.indexOf(place)}${String(n).padStart(2, '0')}`.padEnd(16, '0');
  return `draft-${hex}:${TYPE_OF[place]}.${link}`;
}

/** A version's pack for `place`: its manifest, needs and a made-up hash. */
function packOf(link: string, place: Place, n: number, spec: PlaceSpec): FolderStyle {
  const type = TYPE_OF[place];
  const params: Record<string, unknown>[] = [
    {
      key: 'size',
      kind: 'number',
      label: 'Size',
      default: spec.sizeDefault,
      min: 0,
      max: spec.sizeMax,
      step: 1,
    },
    ...(spec.hasGlow ? [{ key: 'glow', kind: 'boolean', label: 'Glow', default: false }] : []),
  ];
  const checked = validateStylePack(
    {
      format: 'osu-replay-director/style',
      formatVersion: 1,
      id: draftId(link, place, n),
      type,
      name: `${type} ${link}`,
      version: '1.0.0',
      author: 'example',
      license: 'CC0-1.0',
      box:
        type === 'thumbnail'
          ? { width: 1280, height: 720, resize: 'scale' }
          : type === 'results'
            ? { width: 1920, height: 1080, resize: 'scale' }
            : { width: spec.box, height: 100, resize: 'scale' },
      place: type === 'combo' || type === 'pp' ? { x: 24, y: 900 } : { x: 0, y: 0 },
      ...(type === 'results' ? { scene: { natural: 4200 } } : {}),
      params,
      root: [{ type: 'rect', id: 'fill', width: spec.box, height: 100, fill: '#ffffff' }],
    },
    ['style.json'],
  );
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
  const hash = `${link}${PLACES.indexOf(place)}${n}`.padEnd(64, '0').slice(0, 64);
  return { manifest: checked.pack.manifest, needs: checked.pack.needs, sha256: hash };
}

/** The `layout.json` a version writes. */
export function layoutOf(spec: LayoutSpec): LayoutFile {
  const theme = { ...(structuredClone(CLASSIC_THEME) as ComponentTheme), accent: spec.accent };
  const choice = (place: Place) => ({
    ...(spec.sizes[place] === undefined ? {} : { options: { size: spec.sizes[place] } }),
    ...(spec.accents[place] === undefined ? {} : { theme: { accent: spec.accents[place] } }),
  });
  return {
    format: STYLE_FOLDER_FORMAT,
    formatVersion: STYLE_FOLDER_FORMAT_VERSION,
    name: 'Folder',
    author: '',
    description: '',
    ...(spec.shape === undefined ? {} : { shape: spec.shape }),
    ...(spec.horizontalPicture === undefined ? {} : { horizontalPicture: true }),
    ...(spec.playfield === undefined ? {} : { playfield: spec.playfield }),
    theme,
    elements: {
      ...(spec.omit?.includes('combo') === true
        ? {}
        : {
            combo: {
              ...choice('styles/combo'),
              ...(spec.boxes.combo === undefined ? {} : { box: spec.boxes.combo }),
              ...(spec.scales?.combo === undefined ? {} : { scale: spec.scales.combo }),
            },
          }),
      ...(spec.omit?.includes('pp') === true
        ? {}
        : {
            pp: {
              ...choice('styles/pp'),
              ...(spec.boxes.pp === undefined ? {} : { box: spec.boxes.pp }),
              ...(spec.scales?.pp === undefined ? {} : { scale: spec.scales.pp }),
            },
          }),
    },
    cards: { results: choice('cards/results') },
    thumbnail: choice('thumbnail'),
  };
}

/** What one version of a folder is: its drafts by place, the registry holding them, the parts it makes. */
export interface Version {
  link: string;
  n: number;
  spec: VersionSpec;
  styles: Record<Place, FolderStyle>;
  parts: LayoutPresetParts;
}

export function versionOf(link: string, n: number, spec: VersionSpec): Version {
  const styles = Object.fromEntries(
    PLACES.map((place) => [place, packOf(link, place, n, spec.places[place])]),
  ) as Record<Place, FolderStyle>;
  const preset = lookFolderToPreset(
    { layout: layoutOf(spec.layout), styles: new Map(Object.entries(styles)) },
    { appVersion: '0.0.0', createdAt: '2026-01-01T00:00:00.000Z' },
  );
  return { link, n, spec, styles, parts: preset.parts };
}

/** The registry that has every draft of `versions` besides the built-in styles. */
function registryOf(versions: readonly Version[]): StyleRegistry {
  return registryWithPacks(
    BUILTIN_STYLES,
    versions.flatMap((version) =>
      PLACES.map((place) => {
        const own = version.styles[place];
        return packStyleDefinition(own.manifest, own.needs, own.sha256);
      }),
    ),
  );
}

/** How a box style is placed: by its own natural size (what the page's registry says of a draft). */
function placeOfDraft(registry: StyleRegistry, versions: readonly Version[]) {
  const widths = new Map<string, number>();
  for (const version of versions) {
    for (const place of PLACES) {
      widths.set(version.styles[place].manifest.id, version.spec.places[place].box);
    }
  }
  return (styleId: string): StylePlace | undefined => {
    const width = widths.get(styleId);
    if (width === undefined)
      return registry.get(styleId) === undefined
        ? undefined
        : ({ placement: 'anchored' } as StylePlace);
    return { placement: 'box', defaultBox: { width, height: 100 } };
  };
}

/** The place a clip of the folder belongs to. */
function placeOfClip(clip: PlacedClip): Place | null {
  if (clip.kind === 'scene') return clip.scene === 'results' ? 'cards/results' : null;
  return clip.type === 'combo' || clip.type === 'pp' ? (`styles/${clip.type}` as Place) : null;
}

/** A project drawn in version `version` of its folder, as applying the version's parts gives it. */
export function projectIn(version: Version): LookProject {
  const cards = Object.fromEntries(
    SCENE_KINDS.map((kind) => [kind, version.parts.scenes![kind][0]!]),
  ) as Record<SceneKind, SceneChoice>;
  const timeline = buildEditTimeline({
    cards,
    rules: structuredClone(LONG_INTRO_RULES),
    tracks: version.parts.tracks!,
    facts: FACTS,
  });
  return {
    timeline,
    scenes: { ...builtinSceneLooks(), ...(version.parts.scenes ?? {}) },
    thumbnail: version.parts.thumb as ThumbnailDesign,
  };
}

/** The places of the folder as `followLook` is given them: every draft of `versions` is in the family. */
function placesOf(versions: readonly Version[], shown: Version): Record<string, PlaceVersions> {
  return Object.fromEntries(
    PLACES.map((place) => [
      place,
      {
        family: new Set(versions.map((version) => version.styles[place].manifest.id)),
        to: shown.styles[place].manifest.id,
      },
    ]),
  );
}

/** The places `version` gives tracks for: what a link has given when it is the version applied. */
export function givenBy(version: Version | null): Set<string> {
  return new Set(version === null ? [] : placesOfTracks(version.parts, placeOfClip));
}

/**
 * What `followLook` is given to move from `base` to `next` over `versions`; `given` are the places
 * the link has given tracks for (those of the base's tracks when not said).
 */
export function inputOf(
  versions: readonly Version[],
  base: Version | null,
  next: Version,
  mode: LookFollowInput['mode'] = 'merge',
  given: ReadonlySet<string> = givenBy(base),
): LookFollowInput {
  const registry = registryOf(versions);
  return {
    places: placesOf(versions, next),
    placeOf: placeOfClip,
    thumbnailPlace: 'thumbnail',
    placesPlayfield:
      next.spec.layout.shape === 'vertical' && next.spec.layout.horizontalPicture === undefined,
    base: base?.parts ?? null,
    next: next.parts,
    mode,
    given,
    context: { styles: registry, placeOf: placeOfDraft(registry, versions) },
    appears: {},
    backgroundOf: () => ({ dim: 0.5, blur: 0, colour: '#000000' }),
  };
}
