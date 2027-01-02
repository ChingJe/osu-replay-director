import type {
  AvatarRef,
  BoardQuery,
  LiveBoard,
  OrdBridge,
  PlayExtent,
  ProjectMeta,
  SceneData,
  TextValues,
  WidgetFrame,
} from '@ord/core';
import type { AudioSchedule, TimelineEdit } from '@ord/core/edit';

/** State of the playback on screen, as the test build's hook reports it (see `play/test-hook.ts`). */
interface OrdPlaybackSnapshot {
  readonly status: 'idle' | 'running' | 'paused' | 'completed';
  /** Whether the clock runs. */
  readonly playing: boolean;
  /** Beatmap time in ms. */
  readonly time: number;
  /** The span of the timeline. */
  readonly range: { readonly start: number; readonly end: number };
  readonly objectCount: number;
  /** Objects that have their final judgement. */
  readonly judged: number;
  readonly counts: {
    readonly count300: number;
    readonly count100: number;
    readonly count50: number;
    readonly countMiss: number;
  };
  readonly combo: number;
  readonly maxCombo: number;
  readonly score: number;
  readonly accuracy: number;
  /** Playback speed, 1 = normal. */
  readonly speed: number;
  /** How many pictures the player has drawn since it was opened. */
  readonly framesDrawn: number;
  /** The gains (0..1) of the master volume, the music and the effects. */
  readonly gains: { readonly master: number; readonly music: number; readonly effects: number };
  /**
   * Auto only: how often it was generated again (a change of its cursor or
   * options) and a checksum of the latest frames' cursor path.
   */
  readonly autoGenerations: { readonly count: number; readonly checksum: number } | null;
  /** The beatmap time of the last drawn frame whose values `hud` shows; null before the first. */
  readonly hudTime: number | null;
  /** What the HUD widgets show, as of the last drawn frame. */
  readonly hud: {
    readonly unstableRate: number | null;
    /** How many marks the hit error bar has. */
    readonly marks: number;
    readonly judgements: OrdPlaybackSnapshot['counts'];
    readonly keys: {
      readonly labels: string[];
      readonly down: boolean[];
      readonly counts: number[];
      /** Which keys were ever pressed: a pressed key shows its count, even 0, not its name. */
      readonly pressed: boolean[];
      /** The second pair of keys, with the same three lists. */
      readonly other: {
        readonly down: boolean[];
        readonly counts: number[];
        readonly pressed: boolean[];
      };
    };
  };
  /** What each element of the layout, and the playfield, is drawn as (its box before the turn, reference pixels). */
  readonly elements: readonly {
    readonly id: string;
    readonly visible: boolean;
    readonly box: {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    };
    readonly rotation: number;
    readonly opacity: number;
  }[];
  /** What the information widgets show (`HudState.widgets`); null until their sources load. */
  readonly widgets:
    (Omit<WidgetFrame, 'board'> & { readonly leaderboard: LiveBoard | null }) | null;
  /** What the tokens of the text elements write as of the last drawn frame (`{date}`, `{skin}`…). */
  readonly text: TextValues;
  /** The players' profile pictures the widgets draw (`WidgetSources.avatars`); null until loaded. */
  readonly avatars: AvatarRef[] | null;
  /**
   * The board of the first leaderboard clip (`WidgetSources.boards`): its filter text (undefined without one), the order
   * it is ranked in, how many of the scores it lists and its players' names, best first; null until loaded.
   */
  readonly leaderboard: OrdBoardSnapshot | null;
  /** The boards the video and the thumbnail ask for, each with the query that names it. */
  readonly boards: readonly ({ readonly query: BoardQuery } & Partial<OrdBoardSnapshot>)[];
}

/** One leaderboard of the widgets' sources as the test build's hook reports it. */
interface OrdBoardSnapshot {
  filter: string | undefined;
  order: string;
  size: number | undefined;
  players: string[];
}

/** The pixels of one half of a frame: a hash of them, and whether they have more than one colour. */
interface OrdHalfFrame {
  readonly hash: string;
  readonly varied: boolean;
}

/** What an export loaded, as the test build's hook reports it (see `export/test-hook.ts`). */
interface OrdExportSnapshot {
  /** The video's length, ms, whole whatever the job's range. */
  readonly durationMs: number;
  readonly extent: PlayExtent;
  /** The index of the first frame drawn (the range's start), and how many are. */
  readonly firstFrame: number;
  readonly frameCount: number;
  /** The names of the files that were missing, by hash. */
  readonly offline: Record<string, string>;
  /** The play's result as the scenes show it; null when the time line has no scenes. */
  readonly results: SceneData['play'] | null;
  /** `pp.play`'s final pp of the play; null when it was not computed. */
  readonly finalPp: number | null;
  /**
   * A hash of the pixels of each drawn frame a test asked for (`ordTestHashFrames` in the page's
   * storage; the canvas read back before it is encoded), by the frame's place among those drawn
   * (0 for the first, the range's start); filled in as the frames are drawn.
   */
  readonly frameHashes: string[];
  /** The halves of the frames `ordTestHashHalves` lists, by the frame's place among those drawn. */
  halves?: Record<number, { readonly left: OrdHalfFrame; readonly right: OrdHalfFrame }>;
  /** The pictures (PNG data URLs) of the frames `__ordTestKeepFrames` lists, by frame index. */
  pictures?: Record<number, string>;
  /**
   * The fingerprints of the sounds the export mixed, by stage: `mix` (the finished mix, 48 kHz
   * float PCM, before it is encoded) and `media:<hash>` (the sound a media file handed to the
   * mixer); filled in as they are mixed.
   */
  readonly audio: Record<
    string,
    { hash: string; sampleRate: number; channels: number; frames: number }
  >;
  /** The samples of those stages, when `__ordTestKeepAudio` asked for them. */
  audioPcm?: Record<string, { sampleRate: number; channels: Float32Array[] }>;
  /** The mix plan of the export (what sounds when in the video; plain data), once it is made. */
  mixPlan?: unknown;
}

/** Where the studio's preview is, as the test build's hook reports it (see `studio/preview/test-hook.ts`). */
interface OrdPreviewStatus {
  readonly ready: boolean;
  readonly playing: boolean;
  /** Video ms. */
  readonly time: number;
  /** The frame on the picture; -1 before any. */
  readonly frame: number;
  /** Whether the picture is exactly the video's frame at the position. */
  readonly exact: boolean;
  /** Whether the picture shows a card whose data is still on its way. */
  readonly waiting: boolean;
  /** Frames not drawn in the last second because the computer was behind. */
  readonly dropped: number;
  /** How far the exact frame being drawn is, 0–1; null when none is (or it is a short wait). */
  readonly exactProgress: number | null;
  /** The frame rate the preview draws at (fps). */
  readonly rate: number;
  /** Whether play waits for the loudness gain of the sound to be known. */
  readonly loudnessWait: boolean;
  /** Whether the scene data and the views of the cards are made, or the project has no card to need them. */
  readonly scenesPrepared: boolean;
  /** The playbacks the preview holds. */
  readonly sessions: number;
  /**
   * Whether it has a sound, where the sound is (video ms), whether it has run out of sound to
   * play, and the gain at its output (the listening volume).
   */
  readonly audio: {
    readonly on: boolean;
    readonly ms: number | null;
    readonly starved: boolean;
    readonly gain: number;
    /** The loudness normalisation's gain the sound was told (1: none). */
    readonly normalization: number;
  };
  readonly size: { readonly width: number; readonly height: number } | null;
}

/** The status and what the canvas's pixels are (read back from the graphics card: slow with a large frame). */
interface OrdPreviewSnapshot extends OrdPreviewStatus {
  /** A hash of the canvas's pixels, as the export's frame hashes are. */
  readonly hash: string | null;
  /** The share of the canvas's pixels (sampled) that are not black. */
  readonly lit: number | null;
}

declare global {
  /** Set by the build: true in builds made with `ORD_TEST_HOOKS=1`, which add the test hooks. */
  const __ORD_TEST_HOOKS__: boolean;

  interface Window {
    /** Provided by the desktop app's preload script; missing in a plain browser. */
    ord?: OrdBridge;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: what the studio monitor's header shows instead of the studio's own marks (`HeaderMarks`, `playing`). */
    __ordTestMonitorMarks?: object;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: read-only state for the end-to-end tests. */
    __ordTest?: { playback(): OrdPlaybackSnapshot | null };
    /** Only in builds made with `ORD_TEST_HOOKS=1`: the studio's preview, and moving it to a frame. */
    __ordTestMedia?: {
      /**
       * The hash of the pixels of each frame of the library video `sha256` (by its place in
       * presentation order), decoded in `order` (every frame in order when null).
       */
      frameHashes(sha256: string, order: readonly number[] | null): Promise<string[]>;
      /** Window `window` of sound track `track` of the file `sha256`: null when it holds no sound. */
      soundWindow(
        sha256: string,
        track: number,
        window: number,
      ): Promise<{ first: number; length: number; channels: string[] } | null>;
      /** Sound track `track` of the file `sha256` decoded in one go: its first channel and where it begins on the track's clock. */
      soundWhole(sha256: string, track: number): Promise<{ first: number; channel: string }>;
      /** What this computer's decoder says of sound track `track` of the file `sha256`. */
      soundSupport(
        sha256: string,
        track: number,
      ): Promise<{ codec: string; problem: string | null; config: unknown }>;
      /** The window's media memory: its limit and what each cache holds now, bytes (and how many video decoders are open). */
      memory(): {
        limit: number;
        frames: number;
        blocks: number;
        windows: number;
        decoders: number;
        openDecoders: number;
        /** The library pictures' budget (the list's thumbnails and the covers), bytes. */
        pictureLimit: number;
      };
      /** Closes the video decoders that are not decoding, at once; how many were closed. */
      releaseDecoders(): number;
    };
    __ordTestPeaks?: {
      /** The waveform peaks of a sound track of the library file `sha256` for the part of it a clip shows. */
      containerPeaks(
        sha256: string,
        shown: { stream: number; inPoint: number; duration: number; loop: boolean },
      ): Promise<{ binMs: number; length: number; peaks: string } | null>;
    };
    __ordTestPreview?: {
      /** Where the preview is, without reading any pixels: cheap enough to poll. */
      status(): OrdPreviewStatus;
      snapshot(): OrdPreviewSnapshot;
      /** Where the preview is, video ms (cheap like `status`, unlike `snapshot`, which reads the canvas). */
      time(): number;
      /** The canvas as a PNG data URL; null without one. */
      png(): string | null;
      /** The boxes the frame on show draws its elements in, by element id (reference pixels). */
      rects(): Record<string, { x: number; y: number; width: number; height: number }>;
      seekFrame(index: number): void;
      /**
       * Whether the page's list of the library's files has the file `sha256` (as last read). False
       * for a file the list does not know as well as for one it lists as offline, so a test that
       * waits for it to turn false must first have seen it true.
       */
      hasAsset(sha256: string): boolean;
      /** Makes every frame take `ms` more to draw, as a slow computer would. */
      slowDraw(ms: number): void;
      /** Makes each frame an exact draw goes through take `ms` more, as a long project on a slow computer does. */
      slowWarmUp(ms: number): void;
      /** Makes every mixing of the sound take `ms` more, as a long video's sound being read does. */
      slowMix(ms: number): void;
      /** Loses the WebGL context of the preview's canvas. */
      loseContext(): void;
      play(): void;
      pause(): void;
      /** The samples the preview's audio worklet really outputs, for tests that measure them. */
      tap: {
        /** Starts recording the output (what was recorded before is dropped). */
        start(): void;
        /** Puts a mark in the recording now. */
        note(label: string): void;
        /** The context frame of the latest block the worklet played, and how many blocks in a row up to it were silent (recording or not). */
        state(): { frame: number; quietBlocks: number };
        /** Stops, and gives what was recorded from context frame `first`: the RMS and peak of each 10 ms, the gains and the marks. */
        stop(): {
          first: number;
          rms: number[];
          peak: number[];
          /** The same of the samples that reach the speakers (after the listening volume), from context frame `finalFirst`. */
          finalFirst: number;
          finalRms: number[];
          finalPeak: number[];
          norms: [number, number][];
          events: { label: string; frame: number }[];
        };
      };
    };
    /** Only in builds made with `ORD_TEST_HOOKS=1`: records what the player's main audio output (music and hit sounds) plays. */
    __ordTestMasterTap?: {
      start(): void;
      stop(): { rms: number[]; peak: number[] };
    };
    /** Only in builds made with `ORD_TEST_HOOKS=1`: names the play's scene data now made (another name when it was made again); null when it cannot be made. */
    __ordTestPlayScenes?: () => Promise<number | null>;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: writes the prefs and projects still waiting. */
    __ordTestFlush?: () => Promise<void>;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: starts a practice, of the tutorial `tour` when it is given; resolves with why it did not (the page loads again when it did). */
    __ordTestPractise?: (tour?: string) => Promise<string | null>;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: shows a notice as the application does. */
    __ordTestToast?: (
      message: string,
      kind: 'info' | 'success' | 'warning' | 'error',
      options: { durationMs: number; action: { label: string; run(): unknown } },
    ) => unknown;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: pins the rate the studio's preview draws at (the tests compare it with the export's frames), instead of the display's. */
    __ordTestPreviewRate?: number;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: ids of library skins that fail to load, to test what the screen does then. */
    __ordTestFailSkins?: string[];
    /** Only in builds made with `ORD_TEST_HOOKS=1`: the project of the play opened last, as the studio has it now (a file only once it is changed). */
    __ordTestProject?: () => { id: string | null; meta: ProjectMeta; project: unknown } | null;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: applies one timeline edit to the open project as an edit of the user's; the reason it was refused, or null. */
    __ordTestEdit?: (edit: TimelineEdit) => string | null;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: the audio schedule of the open project's whole video, as the export plans it; null when none is open. */
    __ordTestSchedule?: () => AudioSchedule | null;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: ends the timeline's window for a double press, so that the next press is one of its own. */
    __ordTestEndDoublePress?: () => void;
    /** Only in builds made with `ORD_TEST_HOOKS=1`: the render window's exports, by job id. */
    __ordTestExports?: { exports: Record<string, OrdExportSnapshot> };
  }
}
