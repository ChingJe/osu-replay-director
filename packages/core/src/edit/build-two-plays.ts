import { BUILTIN_THEMES } from '../theme/theme.ts';
import { themeIdOfLook } from '../theme/looks.ts';
import type { LookId } from '../theme/looks.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { copyData } from '../field-checks.ts';
import { DEFAULT_BACKGROUNDS } from './build-timeline.ts';
import type { BackgroundDefaults } from './build-timeline.ts';
import { clipEnd } from './clips.ts';
import type {
  ElementClip,
  EditTimeline,
  FailClip,
  GameplayAudioClip,
  GameStems,
  Link,
  OtherPlayEntry,
  PlayfieldClip,
  VideoTrack,
} from './edit-timeline.ts';
import { audioTrack, CLIP_DEFAULTS, restingTransform, videoTrack } from './element-tracks.ts';
import { NAME_LIMITS } from './limits.ts';
import { backgroundClip } from './media-clips.ts';
import { linkOfNew, playPictures, soundOfPlay, sortLinksById } from './play-clips.ts';
import { MIN_SEGMENT_MS, playEnd } from './play-facts.ts';
import { DEFAULT_PLAYFIELD_SEED } from './playfield-look.ts';
import type { PlayfieldSeed } from './playfield-look.ts';
import { factsOf, playField, soundExtentOf } from './plays.ts';
import type { PlayNumber, PlaysFacts } from './plays.ts';
import { setRuleTransitions } from './rule-transitions.ts';
import type { TimelineRules } from './rules.ts';
import { STRUCTURE_IDS } from './structure-tracks.ts';
import { arrangeTwoPlays } from './two-plays-arrangement.ts';

const PLAYS = [1, 2] as const;

/** Of the second play, which has the same song and the same hits: only what it alone does is heard. */
const BESIDE: Readonly<GameStems> = Object.freeze({ musicDb: -60, hitsoundsDb: -60, effectsDb: 0 });

export interface BuildTwoPlaysInput {
  rules: Readonly<TimelineRules>;
  backgrounds?: Readonly<BackgroundDefaults>;
  /** Of the first play and of the second, which share the beatmap and the clock rate. */
  facts: PlaysFacts;
  /** The replay of the second play. */
  second: OtherPlayEntry['replay'];
  /** The names shown of the first player and of the second. */
  players: readonly [string, string];
  look: LookId;
  /** The play on the left side, above in a vertical video. */
  left?: PlayNumber;
  shape?: FrameShape;
  seed?: Readonly<PlayfieldSeed>;
}

/** A play's pictures and sounds, laid where it starts in the video. */
interface LaidPlay {
  readonly field: PlayfieldClip;
  readonly fail: FailClip | null;
  readonly sounds: { readonly play: GameplayAudioClip; readonly fail: GameplayAudioClip | null };
}

const named = (what: string, player: string): string => `${what} · ${player}`;

/** The id of the track of `play` beside those every time line has; the first play's is that one. */
const trackIdOf = (id: string, play: PlayNumber): string => (play === 1 ? id : `${id}-of-${play}`);

/**
 * The time line of a new video of two plays side by side in the styles of `look`: each play in its
 * half with its own elements in a folder of its name, one background under both, and no cards.
 */
export function buildTwoPlaysTimeline(input: BuildTwoPlaysInput): EditTimeline {
  const { rules, facts, players, look, shape = 'horizontal', left = 1 } = input;
  const seed = input.seed ?? DEFAULT_PLAYFIELD_SEED;
  const rate = facts.first.play.clockRate;
  const extents = PLAYS.map((play) => {
    const own = factsOf(facts, play).play;
    if (own.clockRate !== rate) throw new RangeError('Two plays must have the same clock rate');
    const extent = { start: own.start, end: playEnd(own) };
    if (!(extent.end - extent.start >= MIN_SEGMENT_MS)) {
      throw new RangeError(`A play must last at least ${MIN_SEGMENT_MS} ms`);
    }
    return extent;
  }) as [EditTimeline['playExtent'], EditTimeline['playExtent']];
  const plays: Pick<EditTimeline, 'playExtent' | 'others'> = {
    playExtent: extents[0],
    others: [{ play: 2, replay: { ...input.second }, playExtent: extents[1] }],
  };
  const opens: PlayNumber = extents[1].start < extents[0].start ? 2 : 1;
  const origin = extents[opens - 1]!.start;
  const arrangement = arrangeTwoPlays(shape, left, look);
  const links: Link[] = [];

  const lay = (play: PlayNumber): LaidPlay => {
    const own = factsOf(facts, play).play;
    const made = playPictures(own, (own.start - origin) / rate, rules.failure.effectMs, seed.look);
    const place = arrangement.playfields.find((one) => one.play === play)!;
    const placed = () => {
      const transform = restingTransform(place.rect);
      transform.crop.value = [...place.crop];
      return { ...playField(play), transform };
    };
    const field: PlayfieldClip = { id: `playfield-${play}`, ...made.field, ...placed() };
    const failId = play === 1 ? 'fail' : `fail-${play}`;
    const fail: FailClip | null =
      made.fail === null ? null : { id: failId, ...made.fail, ...placed() };
    const stems = play === 1 ? rules.mix.gameplay.stems : BESIDE;
    const soundOf = (picture: PlayfieldClip | FailClip, id: string): GameplayAudioClip =>
      ({ id, ...playField(play), ...soundOfPlay(picture, stems, seed) }) as GameplayAudioClip;
    const heard = soundOf(field, `gameplay-audio-${play}`);
    if (heard.part === 'play') {
      const { start, end } = soundExtentOf(plays, play);
      heard.start += (start - heard.inPoint) / rate;
      Object.assign(heard, { inPoint: start, outPoint: end });
    }
    const failSound =
      fail === null ? null : soundOf(fail, play === 1 ? 'fail-audio' : `fail-audio-${play}`);
    links.push(linkOfNew(field, heard));
    if (fail !== null && failSound !== null) links.push(linkOfNew(fail, failSound));
    return { field, fail, sounds: { play: heard, fail: failSound } };
  };
  const laid = [lay(1), lay(2)] as const;

  const endOf = (clip: PlayfieldClip | FailClip): number => clipEnd(clip, rate);
  const playsEnd = Math.max(...laid.map(({ field }) => endOf(field)));
  const videoEnd = Math.max(...laid.map(({ field, fail }) => endOf(fail ?? field)));

  const elementTrack = (
    type: ElementClip['type'],
    of: PlayNumber | null,
    group: string | null,
  ): VideoTrack => {
    const element = arrangement.elements.find(
      (one) => one.type === type && (of === null || one.play === of),
    )!;
    const own = of === null ? null : laid[of - 1]!.field;
    const start = own?.start ?? 0;
    const id = `${type.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)}${of === null ? '' : `-${of}`}`;
    const clip: ElementClip = {
      id: `${id}-clip`,
      kind: 'element',
      ...(element.play === null ? {} : playField(of ?? opens)),
      start,
      ...CLIP_DEFAULTS,
      type,
      styleId: element.styleId,
      options: copyData(element.options),
      theme: copyData(BUILTIN_THEMES[themeIdOfLook(look)]),
      anchor: 'auto',
      duration: (own === null ? playsEnd : endOf(own)) - start,
      replay: { inPoint: own?.inPoint ?? origin },
      media: { inPoint: 0, speed: 1 },
      transform: restingTransform(element.rect),
    };
    return { ...videoTrack(id, ELEMENT_TYPE_INFO[type].name, [clip]), group };
  };
  const groupOf = (play: PlayNumber): string => `player-${play}`;
  const ofPlayer = (play: PlayNumber): VideoTrack[] =>
    (['accuracy', 'playerInfo'] as const).map((type) => elementTrack(type, play, groupOf(play)));

  const soundTracks = PLAYS.flatMap((play) => {
    const { sounds } = laid[play - 1]!;
    const id = trackIdOf(STRUCTURE_IDS.gameplayAudio, play);
    const { volumeDb } = rules.mix.gameplay;
    const player = players[play - 1]!;
    const own = audioTrack(id, named('Gameplay audio', player), [sounds.play], volumeDb);
    if (sounds.fail === null) return [own];
    if (clipEnd(sounds.play, rate) <= sounds.fail.start) {
      own.clips.push(sounds.fail);
      return [own];
    }
    // The song of the first goes on under its failure, to the end of the other play.
    const failId = trackIdOf(`${STRUCTURE_IDS.gameplayAudio}-fail`, play);
    return [own, audioTrack(failId, named('Fail sound', player), [sounds.fail], volumeDb)];
  });

  sortLinksById(links);
  const built: EditTimeline = {
    ...(shape === 'vertical' ? { shape } : {}),
    clockRate: rate,
    ...plays,
    video: [
      videoTrack(STRUCTURE_IDS.background, 'Background', [
        {
          id: 'background-gameplay',
          ...backgroundClip(0, videoEnd, (input.backgrounds ?? DEFAULT_BACKGROUNDS).gameplay),
        },
      ]),
      ...PLAYS.map((play) => {
        const { field, fail } = laid[play - 1]!;
        return videoTrack(
          trackIdOf(STRUCTURE_IDS.playfield, play),
          named('Playfield', players[play - 1]!),
          fail === null ? [field] : [field, fail],
        );
      }),
      ...ofPlayer(2),
      ...ofPlayer(1),
      elementTrack('mapInfo', null, null),
      elementTrack('comparison', null, null),
      videoTrack(STRUCTURE_IDS.cards, 'Cards', []),
    ],
    audio: [
      ...soundTracks,
      audioTrack(STRUCTURE_IDS.cardMusic, 'Card music', [], rules.mix.cardMusic.volumeDb),
    ],
    groups: [...PLAYS].map((play) => ({
      id: groupOf(play),
      kind: 'video',
      name: players[play - 1]!.slice(0, NAME_LIMITS.group),
      collapsed: false,
    })),
    links,
    master: { ...rules.mix.master },
  };
  setRuleTransitions(built, {
    intro: rules.transitions.intro,
    results: rules.transitions.results,
    failureOut: rules.failure.out,
  });
  return built;
}
