import { boolean, fail, list, number, object, oneOf, text } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import {
  checkElementIdentity,
  checkFades,
  checkId,
  checkMediaSource,
  checkStreams,
  checkTransform,
  checkVolumeLine,
} from '../edit/check-clips.ts';
import type { CheckCounts } from '../edit/check-clips.ts';
import { checkGroups } from '../edit/check-edit-timeline.ts';
import { SKIN_NAME_LENGTH } from '../skin-name-length.ts';
import { checkSavedTransitions } from '../edit/check-transitions.ts';
import {
  checkClipLooks,
  checkLinks,
  checkMembership,
  checkSoundRefs,
  referable,
  uniqueIds,
} from '../edit/check-refs.ts';
import type { EditCheckContext, Unique } from '../edit/check-refs.ts';
import type { LayoutPresetElementClip } from '../edit/preset-tracks.ts';
import type { MediaAudioClip } from '../edit/edit-timeline.ts';
import { PLAYER_FOLDERS } from '../edit/two-plays-names.ts';
import type { VideoKind } from '../edit/video-kind.ts';
import {
  CLIP_SPEED_LIMITS,
  EDIT_LIMITS,
  MAX_SOURCE_MS,
  MAX_VIDEO_MS,
  MIN_CLIP_MS,
  NAME_LIMITS,
  VOLUME_LIMITS,
} from '../edit/limits.ts';

/** Offsets of anchors: within the longest video either way. */
const OFFSETS = Object.freeze({ min: -MAX_VIDEO_MS, max: MAX_VIDEO_MS });

const ROLES = {
  video: ['background', 'playfield', 'cards'],
  audio: ['gameplayAudio', 'cardMusic'],
} as const;

const OF_THE_PLAY: readonly unknown[] = ['gameplayStart', 'gameplayEnd', 'playEnd'];

/** The fields that name a play where a layout preset of `plays` may have them. */
const playKeys = (plays: VideoKind['plays'], may = true): string[] =>
  plays === 2 && may ? ['play'] : [];

function checkAnchor(value: unknown, path: string, plays: VideoKind['plays']): void {
  if (typeof value !== 'object' || value === null) fail(path, 'an anchor');
  const to = (value as { to?: unknown }).to;
  const scene = to === 'sceneStart' || to === 'sceneEnd';
  const fields = object(
    value,
    path,
    scene ? ['to', 'scene', 'offset'] : ['to', 'offset'],
    playKeys(plays, OF_THE_PLAY.includes(to)),
  );
  if (Object.hasOwn(fields, 'play')) oneOf(fields.play, `${path}.play`, [1, 2]);
  oneOf(fields.to, `${path}.to`, [
    'gameplayStart',
    'gameplayEnd',
    'playEnd',
    'sceneStart',
    'sceneEnd',
    'videoStart',
    'videoEnd',
  ]);
  if (scene) oneOf(fields.scene, `${path}.scene`, SCENE_KINDS);
  number(fields.offset, `${path}.offset`, OFFSETS.min, OFFSETS.max);
}

/** A clip's timing; its length when given as one, else null. */
function checkTiming(value: unknown, path: string, plays: VideoKind['plays']): number | null {
  const fields = object(value, path, ['start', 'end']);
  checkAnchor(fields.start, `${path}.start`, plays);
  if (typeof fields.end === 'object' && fields.end !== null && 'duration' in fields.end) {
    const end = object(fields.end, `${path}.end`, ['duration']);
    return number(end.duration, `${path}.end.duration`, MIN_CLIP_MS, MAX_VIDEO_MS);
  }
  checkAnchor(fields.end, `${path}.end`, plays);
  return null;
}

const CLIP_KEYS = ['id', 'kind', 'disabled', 'name', 'timing', 'fadeInMs', 'fadeOutMs'];

const isComparison = (clip: unknown): boolean =>
  typeof clip === 'object' && clip !== null && (clip as { type?: unknown }).type === 'comparison';

function checkElementClip(
  value: unknown,
  path: string,
  { counts, plays }: Pick<ListContext, 'counts' | 'plays'>,
): LayoutPresetElementClip {
  const fields = object(
    value,
    path,
    [...CLIP_KEYS, 'type', 'styleId', 'options', 'theme', 'anchor', 'replay', 'media', 'transform'],
    ['skinName', 'ignoreBeatmapSkin', ...playKeys(plays, !isComparison(value))],
  );
  oneOf(fields.kind, `${path}.kind`, ['element']);
  if (fields.skinName !== undefined) text(fields.skinName, `${path}.skinName`, SKIN_NAME_LENGTH, 1);
  if (fields.ignoreBeatmapSkin !== undefined) {
    boolean(fields.ignoreBeatmapSkin, `${path}.ignoreBeatmapSkin`);
  }
  if (Object.hasOwn(fields, 'play')) oneOf(fields.play, `${path}.play`, [2]);
  checkClipShared(fields, path, plays);
  checkElementIdentity(fields, path);
  if (fields.type === 'comparison' && plays === 1) {
    fail(`${path}.type`, 'one that shows one play: this layout preset is of one');
  }
  if (fields.replay !== null) {
    const replay = object(fields.replay, `${path}.replay`, ['offset']);
    number(replay.offset, `${path}.replay.offset`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
  }
  const media = object(fields.media, `${path}.media`, ['inPoint', 'speed']);
  number(media.inPoint, `${path}.media.inPoint`, -MAX_SOURCE_MS, MAX_SOURCE_MS);
  number(media.speed, `${path}.media.speed`, CLIP_SPEED_LIMITS.min, CLIP_SPEED_LIMITS.max);
  checkTransform(fields.transform, `${path}.transform`, counts);
  return value as LayoutPresetElementClip;
}

function checkMediaClip(
  value: unknown,
  path: string,
  { plays }: Pick<ListContext, 'plays'>,
): MediaAudioClip {
  const fields = object(
    value,
    path,
    [...CLIP_KEYS, 'gainDb', 'volume', 'source', 'inPoint', 'stream', 'loop', 'speed', 'keepPitch'],
    ['streams'],
  );
  oneOf(fields.kind, `${path}.kind`, ['media']);
  checkClipShared(fields, path, plays);
  number(fields.gainDb, `${path}.gainDb`, VOLUME_LIMITS.gain.min, VOLUME_LIMITS.gain.max);
  checkVolumeLine(fields.volume, `${path}.volume`);
  checkMediaSource(fields.source, `${path}.source`);
  number(fields.inPoint, `${path}.inPoint`, 0, MAX_SOURCE_MS);
  checkStreams(fields, path);
  boolean(fields.loop, `${path}.loop`);
  number(fields.speed, `${path}.speed`, CLIP_SPEED_LIMITS.min, CLIP_SPEED_LIMITS.max);
  boolean(fields.keepPitch, `${path}.keepPitch`);
  return value as MediaAudioClip;
}

/**
 * The fields every saved clip has; its fades are held to the clip's length when its timing gives
 * one (placing it on a play cuts them to fit the length it has there).
 */
function checkClipShared(fields: Fields, path: string, plays: VideoKind['plays']): void {
  checkId(fields.id, `${path}.id`);
  boolean(fields.disabled, `${path}.disabled`);
  if (fields.name !== null) text(fields.name, `${path}.name`, NAME_LIMITS.clip, 0);
  const length = checkTiming(fields.timing, `${path}.timing`, plays) ?? MAX_VIDEO_MS;
  checkFades(fields, path, length);
}

interface SavedTracks {
  /** The ids of the saved clips. */
  clips: Set<string>;
  elementClips: { clip: LayoutPresetElementClip; at: string }[];
  sounds: { clip: MediaAudioClip; at: string }[];
}

interface ListContext {
  readonly unique: Unique;
  readonly counts: CheckCounts;
  readonly clips: { count: number };
  readonly plays: VideoKind['plays'];
}

/** What each play of a video has a place of, as `2:playfield` for that of the second. */
const PLACES_OF_PLAYS: readonly string[] = ['playfield', 'gameplayAudio'];

/** One list of tracks: saved tracks and the places of `roles`, each place exactly once. */
function checkTrackList(
  value: unknown,
  path: string,
  kind: 'video' | 'audio',
  saved: SavedTracks,
  context: ListContext,
): Fields[] {
  const roles = ROLES[kind] as readonly string[];
  const max = kind === 'video' ? EDIT_LIMITS.videoTracks : EDIT_LIMITS.audioTracks;
  const seen = new Set<string>();
  const entries = list(value, path, max).map((entry, index) => {
    const at = `${path}[${index}]`;
    if (typeof entry === 'object' && entry !== null && 'role' in entry) {
      // The playfield's place carries the transform its clips are given (with its keyframes).
      const isPlayfield = (entry as { role?: unknown }).role === 'playfield';
      const ofAPlay = PLACES_OF_PLAYS.includes(String((entry as { role?: unknown }).role));
      const place = object(
        entry,
        at,
        isPlayfield ? ['role', 'id', 'transform'] : ['role', 'id'],
        playKeys(context.plays, ofAPlay),
      );
      const role = oneOf(place.role, `${at}.role`, roles);
      if (isPlayfield) checkTransform(place.transform, `${at}.transform`, context.counts);
      const second = Object.hasOwn(place, 'play');
      if (second) oneOf(place.play, `${at}.play`, [2]);
      const key = second ? `2:${role}` : role;
      if (seen.has(key)) fail(`${at}.role`, 'a place not given before');
      seen.add(key);
      context.unique(place.id, `${at}.id`);
      return place;
    }
    const shared = ['id', 'kind', 'name', 'group', 'locked', 'clips'];
    const fields =
      kind === 'video'
        ? object(entry, at, [...shared, 'disabled', 'transitions'])
        : object(entry, at, [...shared, 'muted', 'volumeDb']);
    context.unique(fields.id, `${at}.id`);
    oneOf(fields.kind, `${at}.kind`, [kind]);
    text(fields.name, `${at}.name`, NAME_LIMITS.track, 0);
    if (fields.group !== null) checkId(fields.group, `${at}.group`);
    boolean(fields.locked, `${at}.locked`);
    if (kind === 'video') {
      boolean(fields.disabled, `${at}.disabled`);
    } else {
      boolean(fields.muted, `${at}.muted`);
      number(fields.volumeDb, `${at}.volumeDb`, VOLUME_LIMITS.track.min, VOLUME_LIMITS.track.max);
    }
    const clips = list(fields.clips, `${at}.clips`, EDIT_LIMITS.clips - context.clips.count);
    context.clips.count += clips.length;
    const clipIds = new Set<string>();
    clips.forEach((clip, n) => {
      const clipAt = `${at}.clips[${n}]`;
      if (kind === 'video') {
        const checked = checkElementClip(clip, clipAt, context);
        saved.elementClips.push({ clip: checked, at: clipAt });
        saved.clips.add(context.unique(checked.id, `${clipAt}.id`));
        clipIds.add(checked.id);
      } else {
        const checked = checkMediaClip(clip, clipAt, context);
        saved.sounds.push({ clip: checked, at: clipAt });
        saved.clips.add(context.unique(checked.id, `${clipAt}.id`));
      }
    });
    if (kind === 'video') {
      checkSavedTransitions(fields.transitions, `${at}.transitions`, clipIds, context.unique);
    }
    return fields;
  });
  for (const role of roles) {
    if (!seen.has(role)) fail(path, `a list with the place of ${role}`);
    if (context.plays === 2 && PLACES_OF_PLAYS.includes(role) && !seen.has(`2:${role}`)) {
      fail(path, `a list with the place of ${role} of the second play`);
    }
  }
  return entries;
}

/**
 * Throws `Invalid` at the first field of `value` that is not a valid tracks part for `context`
 * (the layout preset's files; its looks are stored, never resolved).
 */
export function checkLayoutPresetTracks(
  value: unknown,
  path: string,
  context: EditCheckContext,
  plays: VideoKind['plays'] = 1,
): void {
  // Earlier builds wrote `horizontalPicture`; layout presets stored by them carry it still.
  const fields = object(value, path, ['video', 'audio', 'groups', 'links'], ['horizontalPicture']);
  if (Object.hasOwn(fields, 'horizontalPicture')) {
    oneOf(fields.horizontalPicture, `${path}.horizontalPicture`, [true]);
  }
  const unique = uniqueIds();
  const counts: CheckCounts = { keys: 0 };
  const folders = plays === 2 ? PLAYER_FOLDERS : [];
  const kinds = checkGroups(fields.groups, `${path}.groups`, unique, folders);
  const saved: SavedTracks = { clips: new Set(), elementClips: [], sounds: [] };
  const lists = { unique, counts, clips: { count: 0 }, plays };
  const video = checkTrackList(fields.video, `${path}.video`, 'video', saved, lists);
  const audio = checkTrackList(fields.audio, `${path}.audio`, 'audio', saved, lists);
  const groups = (fields.groups as { id: string; kind: 'video' | 'audio' }[]).map(
    ({ id, kind }) => ({
      id,
      kind,
    }),
  );
  checkMembership({ video: video.map(groupOf), audio: audio.map(groupOf), groups }, path, kinds);
  const refs = referable(context);
  for (const { clip, at } of saved.elementClips) {
    checkClipLooks(clip, at, refs);
  }
  for (const { clip, at } of saved.sounds) checkSoundRefs(clip.source, `${at}.source`, refs);
  checkLinks(fields.links, `${path}.links`, saved.clips, unique);
}

function groupOf(track: Fields): { group: string | null } {
  return { group: typeof track.group === 'string' ? track.group : null };
}
