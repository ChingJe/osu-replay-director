/**
 * The strict check of a style profile's tracks part (`ProfileTracks`): as the edit time line's
 * check, for saved tracks: the structure's places each exactly once, element and sound clips only,
 * timed by anchors, and links only between saved clips.
 */

import type { AssetRef } from '../asset-refs.ts';
import {
  boolean,
  fail,
  firstProblem,
  list,
  number,
  object,
  oneOf,
  pattern,
  text,
} from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
import { ELEMENT_ID } from '../layout/layout.ts';
import type { VideoLayout } from '../layout/layout.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import {
  checkId,
  checkMediaSource,
  checkPriority,
  checkTransform,
  checkVolumeLine,
} from '../edit/check-clips.ts';
import type { CheckCounts } from '../edit/check-clips.ts';
import { checkGroups, groupHasKeys } from '../edit/check-edit-timeline.ts';
import {
  checkElementRefs,
  checkLinks,
  checkMembership,
  checkSoundRefs,
  referable,
  uniqueIds,
} from '../edit/check-refs.ts';
import type { EditCheckContext, Unique } from '../edit/check-refs.ts';
import type { ElementClip, MediaAudioClip } from '../edit/edit-timeline.ts';
import { timelineAssets } from '../edit/media-assets.ts';
import type { ProfileTracks } from '../edit/profile-tracks.ts';
import {
  EDIT_LIMITS,
  MAX_SOURCE_MS,
  MAX_VIDEO_MS,
  MIN_CLIP_MS,
  NAME_LIMITS,
  VOLUME_LIMITS,
} from '../edit/limits.ts';

/** Offsets of anchors and the saved groups' key times: within the longest video either way. */
const OFFSETS = Object.freeze({ min: -MAX_VIDEO_MS, max: MAX_VIDEO_MS });

const ROLES = { video: ['main'], audio: ['gameplayAudio', 'cardMusic'] } as const;

function checkAnchor(value: unknown, path: string): void {
  if (typeof value !== 'object' || value === null) fail(path, 'an anchor');
  const to = (value as { to?: unknown }).to;
  const scene = to === 'sceneStart' || to === 'sceneEnd';
  const fields = object(value, path, scene ? ['to', 'scene', 'offset'] : ['to', 'offset']);
  oneOf(fields.to, `${path}.to`, [
    'gameplayStart',
    'gameplayEnd',
    'sceneStart',
    'sceneEnd',
    'videoStart',
    'videoEnd',
  ]);
  if (scene) oneOf(fields.scene, `${path}.scene`, SCENE_KINDS);
  number(fields.offset, `${path}.offset`, OFFSETS.min, OFFSETS.max);
}

/** A clip's timing; its length when given as one, else null. */
function checkTiming(value: unknown, path: string): number | null {
  const fields = object(value, path, ['start', 'end']);
  checkAnchor(fields.start, `${path}.start`);
  if (typeof fields.end === 'object' && fields.end !== null && 'duration' in fields.end) {
    const end = object(fields.end, `${path}.end`, ['duration']);
    return number(end.duration, `${path}.end.duration`, MIN_CLIP_MS, MAX_VIDEO_MS);
  }
  checkAnchor(fields.end, `${path}.end`);
  return null;
}

const CLIP_KEYS = ['id', 'kind', 'disabled', 'name', 'timing'];

function checkElementClip(value: unknown, path: string, counts: CheckCounts): ElementClip {
  const fields = object(value, path, [...CLIP_KEYS, 'elementId', 'follows', 'media', 'transform']);
  oneOf(fields.kind, `${path}.kind`, ['element']);
  checkClipShared(fields, path);
  pattern(fields.elementId, `${path}.elementId`, ELEMENT_ID, 'an element id');
  if (fields.follows !== null) checkId(fields.follows, `${path}.follows`);
  const media = object(fields.media, `${path}.media`, ['inPoint']);
  number(media.inPoint, `${path}.media.inPoint`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
  checkTransform(fields.transform, `${path}.transform`, counts);
  return value as ElementClip;
}

function checkMediaClip(value: unknown, path: string): MediaAudioClip {
  const fields = object(value, path, [
    ...CLIP_KEYS,
    'gainDb',
    'fadeInMs',
    'fadeOutMs',
    'volume',
    'source',
    'inPoint',
    'loop',
  ]);
  oneOf(fields.kind, `${path}.kind`, ['media']);
  const length = checkClipShared(fields, path) ?? MAX_VIDEO_MS;
  number(fields.gainDb, `${path}.gainDb`, VOLUME_LIMITS.gain.min, VOLUME_LIMITS.gain.max);
  const fadeIn = number(fields.fadeInMs, `${path}.fadeInMs`, 0, length);
  const fadeOut = number(fields.fadeOutMs, `${path}.fadeOutMs`, 0, length);
  if (!(fadeIn + fadeOut <= length)) fail(`${path}.fadeOutMs`, 'with the fade in at most the clip');
  checkVolumeLine(fields.volume, `${path}.volume`);
  checkMediaSource(fields.source, `${path}.source`);
  number(fields.inPoint, `${path}.inPoint`, 0, MAX_SOURCE_MS);
  boolean(fields.loop, `${path}.loop`);
  return value as MediaAudioClip;
}

/** The fields every saved clip has; its length when its timing gives one. */
function checkClipShared(fields: Fields, path: string): number | null {
  checkId(fields.id, `${path}.id`);
  boolean(fields.disabled, `${path}.disabled`);
  if (fields.name !== null) text(fields.name, `${path}.name`, NAME_LIMITS.clip, 0);
  return checkTiming(fields.timing, `${path}.timing`);
}

interface SavedTracks {
  sides: Map<string, 'video' | 'audio'>;
  elementClips: { clip: ElementClip; at: string; track: string }[];
  sounds: { clip: MediaAudioClip; at: string }[];
}

/** One list of tracks: saved tracks and the places of `roles`, each place exactly once. */
function checkTrackList(
  value: unknown,
  path: string,
  kind: 'video' | 'audio',
  saved: SavedTracks,
  context: { unique: Unique; counts: CheckCounts; clips: { count: number } },
): Fields[] {
  const roles = ROLES[kind] as readonly string[];
  const max = kind === 'video' ? EDIT_LIMITS.videoTracks : EDIT_LIMITS.audioTracks;
  const seen = new Set<string>();
  const entries = list(value, path, max).map((entry, index) => {
    const at = `${path}[${index}]`;
    if (typeof entry === 'object' && entry !== null && 'role' in entry) {
      const place = object(entry, at, ['role', 'id']);
      const role = oneOf(place.role, `${at}.role`, roles);
      if (seen.has(role)) fail(`${at}.role`, 'a place not given before');
      seen.add(role);
      context.unique(place.id, `${at}.id`);
      return place;
    }
    const shared = ['id', 'kind', 'name', 'group', 'locked', 'clips'];
    const fields =
      kind === 'video'
        ? object(entry, at, [...shared, 'hidden', 'disabled', 'priority'])
        : object(entry, at, [...shared, 'muted', 'volumeDb']);
    const id = context.unique(fields.id, `${at}.id`);
    oneOf(fields.kind, `${at}.kind`, [kind]);
    text(fields.name, `${at}.name`, NAME_LIMITS.track, 0);
    if (fields.group !== null) checkId(fields.group, `${at}.group`);
    boolean(fields.locked, `${at}.locked`);
    if (kind === 'video') {
      boolean(fields.hidden, `${at}.hidden`);
      boolean(fields.disabled, `${at}.disabled`);
      checkPriority(fields.priority, `${at}.priority`);
    } else {
      boolean(fields.muted, `${at}.muted`);
      number(fields.volumeDb, `${at}.volumeDb`, VOLUME_LIMITS.track.min, VOLUME_LIMITS.track.max);
    }
    const clips = list(fields.clips, `${at}.clips`, EDIT_LIMITS.clips - context.clips.count);
    context.clips.count += clips.length;
    clips.forEach((clip, n) => {
      const clipAt = `${at}.clips[${n}]`;
      if (kind === 'video') {
        const checked = checkElementClip(clip, clipAt, context.counts);
        saved.elementClips.push({ clip: checked, at: clipAt, track: id });
        saved.sides.set(context.unique(checked.id, `${clipAt}.id`), 'video');
      } else {
        const checked = checkMediaClip(clip, clipAt);
        saved.sounds.push({ clip: checked, at: clipAt });
        saved.sides.set(context.unique(checked.id, `${clipAt}.id`), 'audio');
      }
    });
    return fields;
  });
  for (const role of roles) if (!seen.has(role)) fail(path, `a list with the place of ${role}`);
  return entries;
}

/**
 * Throws `Invalid` at the first field of `value` that is not a valid tracks part for `context`
 * (the profile's layout and files).
 */
export function checkProfileTracks(value: unknown, path: string, context: EditCheckContext): void {
  const fields = object(value, path, ['video', 'audio', 'groups', 'links']);
  const unique = uniqueIds();
  const counts: CheckCounts = { keys: 0 };
  const kinds = checkGroups(fields.groups, `${path}.groups`, unique, counts, OFFSETS, {
    keys: ['keysFrom'],
    check: (group, at) => {
      if (group.keysFrom !== null) checkAnchor(group.keysFrom, `${at}.keysFrom`);
      // Keys are ms from `keysFrom`: without an anchor they have no meaning, and an anchor
      // without keys would be dead data.
      const keyed = groupHasKeys(group.adjust);
      if (keyed && group.keysFrom === null)
        fail(`${at}.keysFrom`, 'an anchor: the group has keyframes');
      if (!keyed && group.keysFrom !== null)
        fail(`${at}.keysFrom`, 'null: the group has no keyframes');
    },
  });
  const saved: SavedTracks = { sides: new Map(), elementClips: [], sounds: [] };
  const lists = { unique, counts, clips: { count: 0 } };
  const video = checkTrackList(fields.video, `${path}.video`, 'video', saved, lists);
  const videoIds = new Set(video.map((track) => track.id as string));
  const audio = checkTrackList(fields.audio, `${path}.audio`, 'audio', saved, lists);
  const groups = (fields.groups as { id: string; kind: 'video' | 'audio' }[]).map(
    ({ id, kind }) => ({
      id,
      kind,
    }),
  );
  checkMembership({ video: video.map(groupOf), audio: audio.map(groupOf), groups }, path, kinds);
  const refs = referable(context);
  for (const { clip, at, track } of saved.elementClips) {
    checkElementRefs(clip, at, track, videoIds, refs);
  }
  for (const { clip, at } of saved.sounds) checkSoundRefs(clip.source, `${at}.source`, refs);
  checkLinks(fields.links, `${path}.links`, saved.sides, unique);
}

function groupOf(track: Fields): { group: string | null } {
  return { group: typeof track.group === 'string' ? track.group : null };
}

/**
 * A layout of just the elements the saved tracks name (a video element where a sound is taken
 * from it, else a text), so that the references of the clips hold whatever the real layout is.
 */
function namedElements(value: unknown): VideoLayout {
  const types = new Map<string, string>();
  const clipsOf = (tracks: unknown): unknown[] =>
    Array.isArray(tracks)
      ? tracks.flatMap((track) =>
          typeof track === 'object' &&
          track !== null &&
          Array.isArray((track as { clips?: unknown }).clips)
            ? (track as { clips: unknown[] }).clips
            : [],
        )
      : [];
  const { video, audio } = (value ?? {}) as { video?: unknown; audio?: unknown };
  for (const clip of clipsOf(video)) {
    const id = (clip as { elementId?: unknown } | null)?.elementId;
    if (typeof id === 'string' && !types.has(id)) types.set(id, 'text');
  }
  for (const clip of clipsOf(audio)) {
    const source = (clip as { source?: { kind?: unknown; elementId?: unknown } } | null)?.source;
    if (source?.kind === 'element' && typeof source.elementId === 'string') {
      types.set(source.elementId, 'video');
    }
  }
  return { elements: [...types].map(([id, type]) => ({ id, type })) } as unknown as VideoLayout;
}

/**
 * Why `value` is not saved tracks in shape (the files its sound clips play are those it names
 * itself, and the elements it names are taken as there; whether the layout has them is for
 * laying the tracks to say); null when it is. For the tracks a project keeps for its next new
 * time line, whose layout may have changed since.
 */
export function profileTracksProblem(value: unknown): string | null {
  const layout = namedElements(value);
  return firstProblem(() => {
    // Read the files first: a badly shaped value is a problem like any other.
    let assets: AssetRef[];
    try {
      assets = timelineAssets(value as ProfileTracks);
    } catch (error) {
      if (error instanceof TypeError) fail('tracks', 'saved tracks');
      throw error;
    }
    checkProfileTracks(value, 'tracks', { layout, assets });
  });
}
