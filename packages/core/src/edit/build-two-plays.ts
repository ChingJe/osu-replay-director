import { BUILTIN_THEMES } from '../theme/theme.ts';
import { themeIdOfLook } from '../theme/looks.ts';
import type { LookId } from '../theme/looks.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { copyData } from '../field-checks.ts';
import { DEFAULT_BACKGROUNDS } from './build-timeline.ts';
import type { BackgroundDefaults } from './build-timeline.ts';
import { backgroundOfCard, newCard, songOfCard } from './card-clips.ts';
import { clipEnd } from './clips.ts';
import type {
  BackgroundClip,
  ElementClip,
  EditTimeline,
  FailClip,
  GameplayAudioClip,
  Link,
  OtherPlayEntry,
  PlayfieldClip,
  SceneClip,
  SongClip,
  VideoTrack,
} from './edit-timeline.ts';
import { audioTrack, CLIP_DEFAULTS, restingTransform, videoTrack } from './element-tracks.ts';
import { joinFailSounds } from './fail-sound-track.ts';
import { backgroundClip, previewPoint } from './media-clips.ts';
import { linkOfNew, playPictures, soundOfPlay, sortLinksById } from './play-clips.ts';
import { MIN_SEGMENT_MS, playEnd } from './play-facts.ts';
import { DEFAULT_PLAYFIELD_SEED } from './playfield-look.ts';
import type { PlayfieldSeed } from './playfield-look.ts';
import { factsOf, playField, soundExtentOf, withLeftPlay } from './plays.ts';
import type { PlayNumber, PlaysFacts } from './plays.ts';
import { setPlaySide } from './play-side.ts';
import { followPlayOnResults } from './replay.ts';
import { setRuleTransitions } from './rule-transitions.ts';
import { layLayoutPresetTracks } from './preset-tracks-place.ts';
import type { LaidTracks } from './preset-tracks-place.ts';
import { onSidesOf } from './preset-tracks-sides.ts';
import { withSkinFallback } from './preset-tracks-skins.ts';
import type { LayoutPresetTracks } from './preset-tracks.ts';
import { secondPlayMix } from './rules.ts';
import type { CardRule, TimelineRules } from './rules.ts';
import type { SceneChoice } from '../style-packs/scene-styles.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { STRUCTURE_IDS } from './structure-tracks.ts';
import { arrangeTwoPlays } from './two-plays-arrangement.ts';
import { folderOf, trackOf, withPlayerNames } from './two-plays-names.ts';
import type { PlayNames } from './two-plays-names.ts';
import { shapeOf } from './frame-shape.ts';

const PLAYS = [1, 2] as const;

export interface BuildTwoPlaysInput {
  rules: Readonly<TimelineRules>;
  backgrounds?: Readonly<BackgroundDefaults>;
  /** Of the first play and of the second, which share the beatmap and the clock rate. */
  facts: PlaysFacts;
  /** The replay of the second play. */
  second: OtherPlayEntry['replay'];
  players: PlayNames;
  look: LookId;
  /** The play on the left side, above in a vertical video. */
  left?: PlayNumber;
  shape?: FrameShape;
  seed?: Readonly<PlayfieldSeed>;
  /** The look each card starts with, in a style for two plays; absent: a video without cards. */
  cards?: Readonly<Record<'beatmapCard' | 'results', Readonly<SceneChoice>>>;
  /** `seed` of the second play; absent: the same. */
  secondSeed?: Readonly<PlayfieldSeed>;
  /**
   * The saved tracks of a layout preset of two plays, in place of the elements of `look`, with its
   * skins found (`withSkinIds`).
   */
  tracks?: Readonly<LayoutPresetTracks>;
  /** The styles the clips of `tracks` are drawn in; absent: the application's own. */
  styles?: StyleRegistry;
}

/** A play's pictures and sounds, laid where it starts in the video. */
interface LaidPlay {
  readonly field: PlayfieldClip;
  readonly fail: FailClip | null;
  readonly sounds: { readonly play: GameplayAudioClip; readonly fail: GameplayAudioClip | null };
}

/**
 * The time line of a new video of two plays side by side in the styles of `look`: each play in its
 * half with its own elements in a folder of its name, one background under both, a card that opens
 * the video before the first of them starts and one with the results after both are over.
 */
export function buildTwoPlaysTimeline(
  input: BuildTwoPlaysInput,
  report?: Omit<LaidTracks, 'timeline'>,
): EditTimeline {
  const { rules, facts, players, look, shape = 'horizontal', left = 1 } = input;
  const firstSeed = input.seed ?? DEFAULT_PLAYFIELD_SEED;
  const seeds = { 1: firstSeed, 2: input.secondSeed ?? firstSeed };
  const mixes = { 1: rules.mix.gameplay, 2: secondPlayMix(rules.mix) };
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
  const opening = input.cards === undefined ? 0 : cardLength(rules.intro.beatmapCard);
  const arrangement = arrangeTwoPlays(shape, left, look);
  const links: Link[] = [];

  const lay = (play: PlayNumber): LaidPlay => {
    const own = factsOf(facts, play).play;
    const seed = seeds[play];
    const made = playPictures(
      own,
      opening + (own.start - origin) / rate,
      rules.failure.effectMs,
      seed.look,
    );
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
    const { stems } = mixes[play];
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
  const shownUntil = Math.max(...laid.map(({ field, fail }) => endOf(fail ?? field)));
  const backgrounds = input.backgrounds ?? DEFAULT_BACKGROUNDS;
  const around = cardsAround(input, {
    left,
    shape,
    backgrounds,
    shownUntil,
    // The song runs on from a play that was passed, not from a failure effect.
    songAt: shownUntil > playsEnd ? null : Math.max(...extents.map(({ end }) => end)),
  });
  links.push(...around.links);

  const elementTrack = (
    type: ElementClip['type'],
    of: PlayNumber | null,
    group: string | null,
  ): VideoTrack => {
    const element = arrangement.elements.find(
      (one) => one.type === type && (of === null || one.play === of),
    )!;
    const id = `${type.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)}${of === null ? '' : `-${of}`}`;
    const clip: ElementClip = {
      id: `${id}-clip`,
      kind: 'element',
      ...(element.play === null ? {} : playField(of ?? opens)),
      start: opening,
      ...CLIP_DEFAULTS,
      type,
      styleId: element.styleId,
      options: copyData(element.options),
      theme: copyData(BUILTIN_THEMES[themeIdOfLook(look)]),
      anchor: 'auto',
      duration: playsEnd - opening,
      replay: { inPoint: origin },
      media: { inPoint: 0, speed: 1 },
      transform: restingTransform(element.rect),
    };
    return { ...videoTrack(id, ELEMENT_TYPE_INFO[type].name, [clip]), group };
  };
  const folders = PLAYS.map((play) => folderOf(play, players[play - 1]!));
  const ofPlayer = (play: PlayNumber): VideoTrack[] =>
    (['accuracy', 'playerInfo'] as const).map((type) =>
      elementTrack(type, play, folders[play - 1]!.id),
    );

  const soundTracks = PLAYS.flatMap((play) => {
    const { sounds } = laid[play - 1]!;
    const { volumeDb } = mixes[play];
    const player = players[play - 1]!;
    const track = trackOf('gameplayAudio', play, player);
    const own = audioTrack(track.id, track.name, [sounds.play], volumeDb);
    if (sounds.fail === null) return [own];
    const { id, name } = trackOf('failSound', play, player);
    return [own, audioTrack(id, name, [sounds.fail], volumeDb)];
  });

  sortLinksById(links);
  const built: EditTimeline = {
    ...(shape === 'vertical' ? { shape } : {}),
    clockRate: rate,
    ...plays,
    video: [
      videoTrack(
        STRUCTURE_IDS.background,
        'Background',
        [
          {
            id: 'background-gameplay',
            ...backgroundClip(opening, shownUntil - opening, backgrounds.gameplay),
          },
          ...around.backgrounds,
        ].sort((a, b) => a.start - b.start),
      ),
      ...PLAYS.map((play) => {
        const { field, fail } = laid[play - 1]!;
        const { id, name } = trackOf('playfield', play, players[play - 1]!);
        return videoTrack(id, name, fail === null ? [field] : [field, fail]);
      }),
      ...(input.tracks === undefined
        ? [
            ...ofPlayer(2),
            ...ofPlayer(1),
            elementTrack('mapInfo', null, null),
            elementTrack('comparison', null, null),
          ]
        : []),
      videoTrack(STRUCTURE_IDS.cards, 'Cards', around.cards),
    ],
    audio: [
      ...soundTracks,
      audioTrack(STRUCTURE_IDS.cardMusic, 'Card music', around.songs, rules.mix.cardMusic.volumeDb),
    ],
    groups:
      input.tracks === undefined
        ? folders.map((folder) => ({ ...folder, kind: 'video', collapsed: false }))
        : [],
    links,
    master: { ...rules.mix.master },
  };
  joinFailSounds(built, players);
  setRuleTransitions(built, {
    intro: rules.transitions.intro,
    results: rules.transitions.results,
    failureOut: rules.failure.out,
  });
  if (input.tracks === undefined) {
    if (report !== undefined) Object.assign(report, { unplaced: 0, dropped: 0 });
    return joined(built, rules);
  }
  const tracks = withSkinFallback(
    withPlayerNames(onSidesOf(built, input.tracks), players),
    skinOf(seeds[1]),
    shapeOf(built),
    input.styles,
    skinOf(seeds[2]),
  );
  const { timeline, unplaced, dropped } = layLayoutPresetTracks(
    built,
    tracks,
    facts.first.appears,
    { secondAppears: factsOf(facts, 2).appears },
  );
  if (report !== undefined) Object.assign(report, { unplaced, dropped });
  return joined(timeline, rules);
}

/** `timeline`, which was just laid, with the plays following its cards, and its cards the plays. */
function joined(timeline: EditTimeline, rules: Readonly<TimelineRules>): EditTimeline {
  setPlaySide(timeline, rules.transitions);
  followPlayOnResults(timeline);
  return timeline;
}

const cardLength = ({ enabled, duration }: Readonly<CardRule>): number => (enabled ? duration : 0);

/** The cards before and after the plays, with what each comes with. */
function cardsAround(
  { rules, facts, cards }: Readonly<BuildTwoPlaysInput>,
  at: {
    readonly left: PlayNumber;
    readonly shape: FrameShape;
    readonly backgrounds: Readonly<BackgroundDefaults>;
    /** Where the last play is over, its failure effect included, video ms. */
    readonly shownUntil: number;
    /** The beatmap time the song runs on from under the results; null: it does not. */
    readonly songAt: number | null;
  },
) {
  const made = {
    cards: [] as SceneClip[],
    backgrounds: [] as BackgroundClip[],
    songs: [] as SongClip[],
    links: [] as Link[],
  };
  if (cards === undefined) return made;
  const add = (
    id: string,
    scene: 'beatmapCard' | 'results',
    start: number,
    duration: number,
    songOf: (card: SceneClip) => SongClip | null,
  ): void => {
    if (duration === 0) return;
    const choice = { ...cards[scene], options: withLeftPlay(cards[scene].options, at.left) };
    const card = newCard(id, scene, choice, { start, duration, shape: at.shape });
    const background = backgroundOfCard(card, at.backgrounds.cards[scene], at.shape);
    const song = songOf(card);
    made.cards.push(card);
    made.backgrounds.push(background);
    if (song !== null) made.songs.push(song);
    made.links.push(linkOfNew(card, ...(song === null ? [] : [song]), background));
  };
  const { intro, outro } = rules;
  add('beatmap-card', 'beatmapCard', 0, cardLength(intro.beatmapCard), (card) =>
    intro.music === 'preview'
      ? songOfCard(card, previewPoint(facts.first), rules, { first: true, last: true })
      : null,
  );
  add('results', 'results', at.shownUntil, cardLength(outro.results), (card) =>
    outro.music === 'continue' && at.songAt !== null
      ? songOfCard(card, Math.max(0, at.songAt), rules)
      : null,
  );
  return made;
}

const skinOf = ({ look: { skinId, ignoreBeatmapSkin } }: Readonly<PlayfieldSeed>) => ({
  skinId,
  ignoreBeatmapSkin,
});
