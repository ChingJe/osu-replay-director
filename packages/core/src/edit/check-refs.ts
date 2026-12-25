/**
 * The checks of an edit time line's references, shared by the time line's own check and a style
 * layout preset's saved tracks: ids unique across groups, tracks, clips and links; tracks in groups of
 * their own kind; links of clips; element and card clips' looks and the files clips name.
 */

import type { AssetRef } from '../asset-refs.ts';
import { assetReferences } from '../style-packs/style-assets.ts';
import { boolean, fail, list, object } from '../field-checks.ts';
import { checkOptionShape, checkOptionValues } from '../styles/option-schema.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { checkId } from './check-clips.ts';
import { MEDIA_ELEMENT_TYPES, REPLAY_ELEMENT_TYPES } from './clips.ts';
import type { ElementClip, MediaAudioClip, SceneClip } from './edit-timeline.ts';
import { EDIT_LIMITS } from './limits.ts';

/**
 * What a time line is checked against: how strictly its clips' looks are held, and the
 * job's files.
 * - `stored` (a project, a layout preset's tracks, possibly made by another version): a style id
 *   need only be of the id form and of the clip's type (an element's type, or the card's scene),
 *   and option values only be plain values; `resolveClipLooks` resolves them with warnings when
 *   they are used.
 * - `resolved` (an export job): every style is one of `styles`, and every option value is one of
 *   the style's, given and valid.
 */
export type EditCheckContext = {
  /** The files the job reads (`ExportLook.assets`); a user's sound clip must name one of them. */
  assets: readonly AssetRef[];
  /** The time line may hold more than one play; absent: `others` and a clip's `play` are unknown fields. */
  severalPlays?: true;
} & ({ looks: 'stored' } | { looks: 'resolved'; styles: StyleRegistry });

/** Checks an id against the ids seen so far in the time line, and keeps it. */
export type Unique = (id: unknown, at: string) => string;

/** A {@link Unique} of its own: groups, tracks, clips and links share the ids it has seen. */
export function uniqueIds(): Unique {
  const ids = new Set<string>();
  return (id, at) => {
    const checked = checkId(id, at);
    if (ids.has(checked)) fail(at, 'an id no other group, track, clip, transition or link has');
    ids.add(checked);
    return checked;
  };
}

/** The tracks and groups {@link checkMembership} reads: a track without `group` is in none. */
interface Membership {
  video: readonly { group?: string | null }[];
  audio: readonly { group?: string | null }[];
  groups: readonly { id: string; kind: 'video' | 'audio' }[];
}

/** Every track's group exists and is of its kind; every group has tracks, adjacent in their list. */
export function checkMembership(
  timeline: Membership,
  path: string,
  kinds: ReadonlyMap<string, 'video' | 'audio'>,
): void {
  for (const kind of ['video', 'audio'] as const) {
    const tracks = timeline[kind];
    const closed = new Set<string>();
    tracks.forEach((track, index) => {
      const at = `${path}.${kind}[${index}].group`;
      const group = track.group ?? null;
      const before = index > 0 ? (tracks[index - 1]!.group ?? null) : null;
      if (before !== null && before !== group) closed.add(before);
      if (group === null) return;
      if (kinds.get(group) !== kind) fail(at, `a ${kind} group of the time line, or null`);
      if (closed.has(group)) fail(at, `next to the other tracks of group ${group}`);
    });
  }
  timeline.groups.forEach((group, index) => {
    const tracks = group.kind === 'video' ? timeline.video : timeline.audio;
    if (!tracks.some((track) => track.group === group.id)) {
      fail(`${path}.groups[${index}]`, 'a group with at least one track');
    }
  });
}

/** What clips refer to outside the time line, for {@link checkClipLooks} and {@link checkSoundRefs}. */
export interface Referable {
  context: EditCheckContext;
  assets: ReadonlyMap<string, AssetRef>;
}

export function referable(context: EditCheckContext): Referable {
  return { context, assets: new Map(context.assets.map((asset) => [asset.sha256, asset])) };
}

/** What {@link checkClipLooks} reads of a clip: an element clip's, or a card's. */
type LookedClip =
  | (Pick<ElementClip, 'type' | 'styleId' | 'options' | 'media'> & { replay: object | null })
  | Pick<SceneClip, 'scene' | 'styleId' | 'options'>;

/**
 * A clip's look, an element's or a card's: its options as plain values (stored) or as the style's,
 * complete (resolved, with the style registered and every file its options name among the job's
 * `assets`). An element clip also reads the replay (`replay` is not null) only if its type does
 * (`REPLAY_ELEMENT_TYPES`), and a picture or video starts in its file at 0 or later.
 */
export function checkClipLooks(clip: LookedClip, at: string, refs: Referable): void {
  const { context } = refs;
  if (context.looks === 'stored') {
    checkOptionShape(clip.options, `${at}.options`);
  } else {
    const style = context.styles.get(clip.styleId);
    if (style === undefined) fail(`${at}.styleId`, 'a style this version has');
    checkOptionValues(style.options, clip.options, `${at}.options`);
    for (const file of assetReferences({ clips: [clip] }, context.styles).known.keys()) {
      if (!refs.assets.has(file)) fail(`${at}.options`, "a file of the job's assets");
    }
  }
  if ('scene' in clip) return;
  // Only a clip that shows no file may start its content before 0 (a trimmed-earlier clip).
  if (MEDIA_ELEMENT_TYPES.includes(clip.type) && clip.media.inPoint < 0) {
    fail(`${at}.media.inPoint`, 'at least 0 for a clip that shows a file');
  }
  if (clip.replay !== null && !REPLAY_ELEMENT_TYPES.includes(clip.type)) {
    fail(`${at}.replay`, 'null: a clip of this type reads nothing of the replay');
  }
}

/** A sound clip's source names a file of the job. */
export function checkSoundRefs(
  source: MediaAudioClip['source'],
  at: string,
  refs: Referable,
): void {
  const listed = refs.assets.get(source.asset.sha256);
  if (listed === undefined || listed.type !== source.asset.type) {
    fail(`${at}.asset`, "a file of the job's assets");
  }
}

/**
 * Links: sorted by id, each of at least two distinct clips (`clips`: every clip's id), sorted by
 * id, and every clip in at most one link.
 */
export function checkLinks(
  value: unknown,
  path: string,
  clips: ReadonlySet<string>,
  unique: Unique,
): void {
  const linked = new Set<string>();
  let previous: string | null = null;
  list(value, path, EDIT_LIMITS.links).forEach((link, index) => {
    const at = `${path}[${index}]`;
    const fields = object(link, at, ['id', 'clips', 'fadesLinked']);
    const id = unique(fields.id, `${at}.id`);
    if (previous !== null && !(id > previous)) fail(`${at}.id`, 'after the link before it by id');
    previous = id;
    const members = list(fields.clips, `${at}.clips`, EDIT_LIMITS.clips);
    if (members.length < 2) fail(`${at}.clips`, 'at least two clips');
    let before: string | null = null;
    members.forEach((member, position) => {
      const memberAt = `${at}.clips[${position}]`;
      const clip = checkId(member, memberAt);
      if (!clips.has(clip)) fail(memberAt, 'a clip of the time line');
      if (before !== null && !(clip > before)) fail(memberAt, 'after the clip before it by id');
      before = clip;
      if (linked.has(clip)) fail(memberAt, 'a clip in no other link');
      linked.add(clip);
    });
    boolean(fields.fadesLinked, `${at}.fadesLinked`);
  });
}
