/**
 * The checks of an edit time line's references, shared by the time line's own check and a style
 * layout preset's saved tracks: ids unique across groups, tracks, clips and links; tracks in groups of
 * their own kind; links of clips; clips naming the layout's elements
 * and the job's files.
 */

import type { AssetRef } from '../asset-refs.ts';
import { boolean, fail, list, object } from '../field-checks.ts';
import type { VideoLayout } from '../layout/layout.ts';
import type { ElementType } from '../styles/element-types.ts';
import { checkId } from './check-clips.ts';
import { MEDIA_ELEMENT_TYPES, REPLAY_ELEMENT_TYPES } from './clips.ts';
import type { ElementClip, MediaAudioClip } from './edit-timeline.ts';
import { EDIT_LIMITS } from './limits.ts';

/** What a time line is checked against: the layout it goes with, and the job's files. */
export interface EditCheckContext {
  layout: Readonly<VideoLayout>;
  /** The files the job reads (`ExportLook.assets`); a user's sound clip must name one of them. */
  assets: readonly AssetRef[];
}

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

/** What clips refer to outside the time line, for {@link checkElementRefs} and {@link checkSoundRefs}. */
export interface Referable {
  elements: ReadonlyMap<string, ElementType>;
  assets: ReadonlyMap<string, AssetRef>;
}

export function referable(context: EditCheckContext): Referable {
  return {
    elements: new Map(context.layout.elements.map((element) => [element.id, element.type])),
    assets: new Map(context.assets.map((asset) => [asset.sha256, asset])),
  };
}

/**
 * An element clip names an element of the layout (not the playfield). It reads the replay
 * (`replay` is not null) only if the element's type does (`REPLAY_ELEMENT_TYPES`).
 */
export function checkElementRefs(
  clip: Pick<ElementClip, 'elementId' | 'media'> & { replay: object | null },
  at: string,
  refs: Referable,
): void {
  const type = refs.elements.get(clip.elementId);
  if (type === undefined || type === 'playfield') {
    fail(`${at}.elementId`, 'an element of the layout other than the playfield');
  }
  // Only an element without a file may start its content before 0 (a clip trimmed earlier).
  if (type !== undefined && MEDIA_ELEMENT_TYPES.includes(type) && clip.media.inPoint < 0) {
    fail(`${at}.media.inPoint`, 'at least 0 for an element that shows a file');
  }
  if (type !== undefined && clip.replay !== null && !REPLAY_ELEMENT_TYPES.includes(type)) {
    fail(`${at}.replay`, 'null: an element of this type reads nothing of the replay');
  }
}

/** A sound clip's source names a video element of the layout, or a file of the job. */
export function checkSoundRefs(
  source: MediaAudioClip['source'],
  at: string,
  refs: Referable,
): void {
  if (source.kind === 'element') {
    if (refs.elements.get(source.elementId) !== 'video') {
      fail(`${at}.elementId`, 'a video element of the layout');
    }
    return;
  }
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
