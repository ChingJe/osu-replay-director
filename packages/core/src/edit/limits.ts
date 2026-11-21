/**
 * The limits of an edit time line. `checkEditTimeline` refuses data beyond them (never cuts it);
 * the edit operations refuse an edit that would go beyond them.
 */

/** How many of each a time line holds at most. */
export const EDIT_LIMITS = Object.freeze({
  videoTracks: 64,
  audioTracks: 32,
  groups: 32,
  /** Clips of all tracks together. */
  clips: 2000,
  links: 1000,
  /** Keyframes of the whole time line. */
  keys: 20_000,
});

/** Keyframes of one property of a clip at most. */
export const MAX_KEYS_PER_PROPERTY = 500;
/** Volume points of one audio clip at most. */
export const MAX_VOLUME_POINTS = 500;

/**
 * Playfield clips drawn at the same instant, over every track: each is a playback of its own,
 * rendered every frame.
 */
export const MAX_SIMULTANEOUS_PLAYS = 4;

/** The longest video, ms (6 hours): no clip ends later. */
export const MAX_VIDEO_MS = 6 * 60 * 60 * 1000;
/**
 * How far a source time (a clip's `inPoint`, a keyframe's `at`, a volume point) may be from 0, ms:
 * a bound for data from outside, far beyond any song or video.
 */
export const MAX_SOURCE_MS = 24 * 60 * 60 * 1000;

/** What a file clip's speed may be: file ms per video ms, 10 % to 1000 %. */
export const CLIP_SPEED_LIMITS = Object.freeze({ min: 0.1, max: 10 });

/** The shortest element, song and media clip, ms. */
export const MIN_CLIP_MS = 100;
/**
 * A card's clip: from a second to the longest video (a card is lengthened when what is put on the
 * time line makes the video longer than it).
 */
export const SCENE_CLIP_LIMITS = Object.freeze({ min: 1000, max: MAX_VIDEO_MS });
/** The length a card has in the rules a new time line is made by: 1–60 s. */
export const CARD_RULE_LIMITS = Object.freeze({ min: 1000, max: 60_000 });
/** What a background clip's dimming (0–1) and blur (reference pixels) may be. */
export const BACKGROUND_LIMITS = Object.freeze({
  dim: { min: 0, max: 1 },
  blur: { min: 0, max: 100 },
});
/** A failure effect's length (and its audio's). */
export const FAIL_CLIP_LIMITS = Object.freeze({ min: 500, max: 3000 });

/**
 * The play's clock rate (DT 1.5, HT 0.75, custom speeds): beatmap ms per video ms. Bounded so that
 * a clip's length (its beatmap range over the rate) stays finite and meaningful.
 */
export const CLOCK_RATE_LIMITS = Object.freeze({ min: 0.1, max: 10 });

/** Names: a group's 1–40 characters, a track's 0–40, a clip's 0–80. */
export const NAME_LIMITS = Object.freeze({ group: 40, track: 40, clip: 80 });

/** A draw priority: a whole number in this range, never 0. */
export const PRIORITY_LIMITS = Object.freeze({ min: -99, max: 99 });

/** The values of transforms. */
export const TRANSFORM_LIMITS = Object.freeze({
  /** Reference pixels: ten frames either way. */
  position: { x: 19_200, y: 10_800 },
  scale: { min: 0.01, max: 20 },
  rotation: { min: -3600, max: 3600 },
});

/**
 * Volumes, dB: `track` for a track's and the master bus's; `gain` for a clip's
 * gain, a volume point and a stem (the stems of a clip, of the mix rules and of the mixer alike).
 */
export const VOLUME_LIMITS = Object.freeze({
  track: { min: -60, max: 12 },
  gain: { min: -60, max: 24 },
});

/** A transition's length, ms. */
export const TRANSITION_LIMITS = Object.freeze({ min: 200, max: 3000 });
/** The length a transition has when it is put on a clip. */
export const TRANSITION_DEFAULT_MS = 1000;

/** The lengths of the fade at the ends of an exported range, ms (0 switches it off). */
export const RANGE_FADE_LIMITS = Object.freeze({ min: 100, max: 10_000 });

/** The loudness targets the master bus accepts, LUFS (YouTube plays at -14). */
export const TARGET_LUFS_LIMITS = Object.freeze({ min: -24, max: -9 });

/**
 * How many measured mixes the preview keeps to measure the loudness of the next one from the first
 * block an edit changed (undo and redo go back and forth between a few). A kept mix is about as
 * large as the plan it was measured for (the text of its cues) plus about 100 KB for each 22
 * minutes of sound: some 2 MB for a project of that length with a hit sound at every circle.
 */
export const MEASURED_MIXES_KEPT = 3;
