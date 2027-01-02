/**
 * A layout preset and what the application has: the parts of the look as it is now (the
 * studio's project, and the player's settings for what a project does not keep), and the look a
 * layout preset's parts give.
 *
 * A project keeps the look of new cards, the time line (whose clips carry their own looks, themes,
 * skins and gameplay looks), the intro skip, the thumbnail and the YouTube text; Auto's cursor and
 * the video export settings are the player's settings, so applying a layout preset sets those
 * there, as the player's own menus do.
 * No volume the user listens at is among them: the mix is the project's (the time line rules).
 */

import {
  DEFAULT_SKIN_ID,
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  LAYOUT_PRESET_PARTS,
  layoutPresetWithParts,
  legacyThemePaste,
  thumbnailWithSetValues,
  SCENE_KINDS,
  packStyleIds,
  sameData,
  skinByName,
  withFollowedAccent,
  withThumbnailSkinId,
  withThumbnailSkinName,
  withoutPlayValues,
  gameplayOfSeed,
  missingSkinsOf,
  seedOfSkinPart,
} from '@ord/core';
import type {
  LayoutPreset,
  LayoutPresetAsset,
  LayoutPresetParts,
  LayoutPresetStylePack,
  SceneKind,
  SceneLooks,
  SkinInfo,
  SkinPart,
  ThumbnailDesign,
} from '@ord/core';
import {
  DEFAULT_PLAYFIELD_SEED,
  SKIN_LIMIT,
  TOO_MANY_SKINS,
  applyLayoutPresetScenes,
  applyLayoutPresetTracks,
  cardLooksOf,
  withSceneSkinIds,
  withSceneSkinNames,
  layoutPresetTracksOf,
  withSkinIds,
  newPlayfieldSeed,
  ofPlayer,
  primaryPlayfieldLook,
  timelineRulesOf,
  withCardsWithinRules,
  withClipTheme,
  withPlaySideOnTracks,
  withPlayfieldSeed,
  withRulesMix,
  withoutPlayerNames,
  shapeOf,
} from '@ord/core/edit';
import type {
  AppliedTracks,
  EditContext,
  PlayNames,
  PlayNumber,
  PlayfieldSeed,
  SkinFallback,
  TimelineRules,
} from '@ord/core/edit';
import type { ProjectScenes } from '../playback/video-look.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { layingNotes } from '../project/laying-notes.ts';
import { cardBackgroundOf } from '../project/project.ts';
import type { StudioProject } from '../project/project.ts';
import { installedPacks } from '../render/pack/installed-packs.ts';
import { boxesBeforeDrawing } from './places-before-drawing.ts';
import { withAwaySceneSkins } from './unnamed-skins.ts';

/**
 * How the time line rules are read back from a project: what its time line cannot say (a card
 * that is off, the failure effect of a play that passed) is `base`'s, and `failed` tells whether
 * the play failed (its results then have no music by the rules, whatever they say).
 */
export interface RulesReading {
  readonly base: Readonly<TimelineRules>;
  readonly failed: boolean;
}

/** Where the layout preset a project is made with is looked up. */
export interface RulesPresets {
  find(layoutPresetId: string | null): {
    readonly layoutPreset: { readonly parts: Pick<LayoutPresetParts, 'timeline'> };
  } | null;
}

/**
 * What the rules of `project` are read back against: the `timeline` part of the layout preset
 * the project is made with (the one the Layouts tab marks, which saving writes to and Modified
 * compares with), as the library has it now. A project made with a built-in preset or the
 * default look, or whose layout preset is gone or keeps no rules, is read against the rules a new
 * project of it would be laid out by: the settings' (the program's, with the settings' intro
 * music and loudness switch).
 */
export function rulesBaseOf(
  project: Pick<StudioProject, 'layoutPresetId'>,
  layoutPresets: RulesPresets,
  prefs: Pick<Prefs, 'export'>,
): Readonly<TimelineRules> {
  return (
    layoutPresets.find(project.layoutPresetId)?.layoutPreset.parts.timeline ?? prefs.export.timeline
  );
}

/** What of the application makes the look: the project, the settings and the project's skin's name. */
export interface LookSources {
  readonly project: Pick<
    StudioProject,
    'scenes' | 'skipIntro' | 'timeline' | 'thumbnail' | 'youtube' | 'auto'
  >;
  readonly prefs: Pick<Prefs, 'auto' | 'export'>;
  /** How the time line rules are read back (see `rulesBaseOf`). */
  readonly rules: RulesReading;
  /** The project's frame length, ms (the tracks' anchors are rounded to it). */
  readonly frameMs: number;
  /** The name of the skin of the first playfield clip; null when it is not known (yet). */
  readonly skinName: string | null;
  /**
   * The name of the skin whose id a clip's mod icons are of, in the library as it is now; absent:
   * no name is known, and no clip is saved with a skin.
   */
  readonly skinNameOf?: (skinId: string) => string | null;
  /** Of a video of two plays: `skinName` of the second, and what the two are called. */
  readonly secondSkinName?: string | null;
  readonly players?: PlayNames | undefined;
}

function rulesToKeep({
  project,
  rules,
}: Pick<LookSources, 'rules'> & {
  readonly project: Pick<StudioProject, 'timeline'>;
}): ReturnType<typeof withCardsWithinRules> {
  return withCardsWithinRules(timelineRulesOf(project.timeline, rules.base, rules.failed));
}

export function shortenedCards(sources: Parameters<typeof rulesToKeep>[0]): SceneKind[] {
  return rulesToKeep(sources).shortened;
}

export function currentParts(sources: LookSources): LayoutPresetParts {
  const { project, prefs, skinName } = sources;
  // The skins of the mod icons are kept by name; without the names none is known and none is kept.
  const nameOf = sources.skinNameOf ?? ((): null => null);
  const tracks = layoutPresetTracksOf(project.timeline, sources.frameMs, sources.skinNameOf);
  const { players } = sources;
  const parts: LayoutPresetParts = structuredClone({
    scenes: withSceneSkinNames(cardLooksOf(project.timeline, project.scenes), nameOf),
    timeline: rulesToKeep(sources).rules,
    tracks: players === undefined ? tracks : withoutPlayerNames(tracks, players),
    // The project's own cursor when it plays Auto; a replay's project has none, so the settings'.
    cursor: { auto: project.auto?.cursor ?? prefs.auto.cursor },
    export: {
      video: prefs.export.video,
      fileNameTemplate: prefs.export.output.fileNameTemplate,
    },
    thumb: withThumbnailSkinName(withoutPlayValues(project.thumbnail), nameOf),
    youtube: project.youtube,
  });
  // A layout preset keeps one skin and gameplay look of each play: its first playfield clip's, its
  // first game sound clip's hit sound choice, and the project's intro skip.
  const gameplayOf = (play: PlayNumber) =>
    gameplayOfSeed(
      newPlayfieldSeed(project.timeline, DEFAULT_PLAYFIELD_SEED, play),
      project.skipIntro,
    );
  const secondSkinName = project.timeline.others === undefined ? undefined : sources.secondSkinName;
  if (skinName !== null && secondSkinName !== null) {
    parts.skin = { name: skinName, gameplay: gameplayOf(1) };
    if (secondSkinName !== undefined) {
      parts.skin.others = [{ play: 2, name: secondSkinName, gameplay: gameplayOf(2) }];
    }
  }
  return orderedParts(parts);
}

/** `parts` in the order of the parts, as a layout preset lists them. */
export function orderedParts(parts: LayoutPresetParts): LayoutPresetParts {
  return Object.fromEntries(
    LAYOUT_PRESET_PARTS.filter((part) => Object.hasOwn(parts, part)).map((part) => [
      part,
      parts[part],
    ]),
  ) as LayoutPresetParts;
}

/**
 * What a project takes from a layout preset just saved from it, to be one step: the layout preset
 * it is now made with (`layoutPresetId`, when given) and, when the saved `parts` have the cards'
 * look, that as the look of new cards (so that a card put in later is what was saved). Null when
 * that changes nothing. A skin `away` says cannot be read now stays the project's.
 */
export function followingSaved(
  project: Pick<StudioProject, 'scenes' | 'timeline' | 'madeChanges'>,
  parts: Readonly<LayoutPresetParts>,
  layoutPresetId: string | null,
  skins: readonly SkinInfo[] | null = null,
  away: (skinId: string) => boolean = () => false,
): Partial<StudioProject> | null {
  const change: Partial<StudioProject> = {};
  if (layoutPresetId !== null) change.layoutPresetId = layoutPresetId;
  // The layout preset has the look now: what differed when the project was made is in it.
  if (project.madeChanges) change.madeChanges = null;
  if (parts.scenes !== undefined) {
    // The saved looks name their skins; the project's own are of ids of this library.
    const saved = withModIconSkins({ scenes: parts.scenes }, skins).scenes!;
    const scenes = withAwaySceneSkins(saved, project, away) as ProjectScenes;
    if (!sameData(scenes, project.scenes)) change.scenes = structuredClone(scenes);
  }
  return Object.keys(change).length > 0 ? change : null;
}

/**
 * `parts` as applying them would show their themes: the classic theme (the default one, or in the
 * settings' accent) is in the settings' accent (`withFollowedAccent`). For comparing the project's
 * look with the layout preset's.
 */
export function partsAsApplied(
  parts: Readonly<LayoutPresetParts>,
  prefs: Pick<Prefs, 'export'>,
): Readonly<LayoutPresetParts> {
  return withFollowedAccent(parts, prefs.export.accent);
}

/** The part of a project's look, besides its scenes, that a layout preset's parts give. */
export type LookFromParts = Partial<Pick<StudioProject, 'thumbnail' | 'youtube'>>;

/**
 * The thumbnail and YouTube text that `parts` give; nothing for a part it does not have. The
 * thumbnail has no typed values but the project's own `fields` and `player` (a preset holds none).
 * The theme is the thumbnail's own: it comes with the design. Shared by applying a layout preset
 * to a project and by a new project starting from one.
 */
export function lookFromParts(
  parts: Readonly<LayoutPresetParts>,
  own: Pick<ThumbnailDesign, 'fields' | 'player'> = { fields: {} },
  skins?: readonly SkinInfo[] | null,
  onMissing: (name: string) => void = () => {},
): LookFromParts {
  const look: LookFromParts = {};
  // The values typed for one play are not a preset's; the project keeps its own (`fields` and
  // the player's avatar and country).
  if (parts.thumb !== undefined) {
    // The thumbnail's mod icons are of the skin of the name the layout preset has, when the
    // library has one. With no `skins` given the name stays for the caller, who has the library.
    let design: ThumbnailDesign = structuredClone(parts.thumb);
    if (skins !== undefined) {
      const named = withThumbnailSkinId(
        design,
        (name) => skinByName(skins ?? [], name)?.id ?? null,
      );
      if (named.missing !== null && skins !== null) onMissing(named.missing);
      design = named.design;
    }
    const thumbnail: ThumbnailDesign = { ...design, fields: structuredClone(own.fields) };
    if (own.player !== undefined) thumbnail.player = structuredClone(own.player);
    look.thumbnail = thumbnail;
  }
  if (parts.youtube !== undefined) look.youtube = { ...parts.youtube };
  return look;
}

/** What a layout preset's mod icons of a skin the library has not are told as. */
export function missingSkinNotice(name: string): string {
  return `The skin “${name}” of the layout preset's mod icons is not in the library: text badges are used`;
}

/** What a layout preset's skin elements of a skin the library has not are told as; `used` is the skin they take instead. */
export function missingElementSkinNotice(name: string, used: string): string {
  return `The skin “${name}” of the layout preset's skin elements is not in the library: ${used} is used`;
}

/** The name of the skin `skinId` in the library's `skins`; the words for a skin the list lacks. */
export function skinNameIn(skins: readonly SkinInfo[], skinId: string): string {
  return skins.find((skin) => skin.id === skinId)?.name ?? 'the project’s skin';
}

/**
 * `look`'s scenes and thumbnail with the skins of their mod icons turned from names (as a layout
 * preset keeps them) into ids of `skins`, the library's; a name no skin has leaves text badges and
 * is in `missing`, once. Without `skins` (not read) every name is dropped and none is missing.
 */
export function withModIconSkins(
  look: { scenes?: Readonly<SceneLooks>; thumbnail?: Readonly<ThumbnailDesign> },
  skins: readonly SkinInfo[] | null,
): { scenes?: SceneLooks; thumbnail?: ThumbnailDesign; missing: string[] } {
  const idOf = (name: string): string | null => skinByName(skins ?? [], name)?.id ?? null;
  const missing: string[] = [];
  const found = (name: string): void => {
    if (skins !== null && !missing.includes(name)) missing.push(name);
  };
  const result: { scenes?: SceneLooks; thumbnail?: ThumbnailDesign; missing: string[] } = {
    missing,
  };
  if (look.scenes !== undefined) {
    const laid = withSceneSkinIds(look.scenes, idOf);
    laid.missing.forEach(found);
    result.scenes = laid.looks;
  }
  if (look.thumbnail !== undefined) {
    const laid = withThumbnailSkinId(look.thumbnail, idOf);
    if (laid.missing !== null) found(laid.missing);
    result.thumbnail = laid.design;
  }
  return result;
}

/** Applying a layout preset failed as a whole; the message is for the user and nothing was changed. */
export class LayoutPresetApplyError extends Error {
  /** The message without what only the studio offers (its Skin menu), for the command line. */
  readonly outsideStudio: string;

  constructor(message: string, outsideStudio = message) {
    super(message);
    this.outsideStudio = outsideStudio;
  }
}

/** Why a layout preset does not fit a time line (`detail`), as a {@link LayoutPresetApplyError}. */
function applyError(detail: string): LayoutPresetApplyError {
  if (/\bdifferent skins\b/.test(detail)) {
    return new LayoutPresetApplyError(
      TOO_MANY_SKINS,
      `The layout preset could not be applied. ${SKIN_LIMIT}`,
    );
  }
  return new LayoutPresetApplyError(plainReason(detail));
}

/** Why a layout preset does not fit a time line, in words for the user. */
function plainReason(detail: string): string {
  const what = /\bkeys\b/.test(detail)
    ? 'the time line would have too many keyframes'
    : /\bwithin \d+\b/.test(detail)
      ? 'the time line would have too many tracks or clips'
      : 'it does not fit this time line';
  return `The layout preset could not be applied: ${what}.`;
}

/** What applying tracks did that the user is told, besides what could not be done (see `appliedNotes`). */
export function appliedNotes(
  applied: Pick<AppliedTracks, 'keptKeyframes' | 'added' | 'removed'>,
): string[] {
  const notes: string[] = [];
  const { keptKeyframes, added, removed } = applied;
  if (keptKeyframes > 0) {
    notes.push(
      `${keptKeyframes} clip${keptKeyframes === 1 ? '' : 's'} kept ${keptKeyframes === 1 ? 'its' : 'their'} keyframes`,
    );
  }
  const n = (count: number): string => `${count} track${count === 1 ? '' : 's'}`;
  if (added > 0 && removed > 0) notes.push(`${n(added)} added, ${removed} removed`);
  else if (added > 0) notes.push(`${n(added)} added`);
  else if (removed > 0) notes.push(`${n(removed)} removed`);
  return notes;
}

/**
 * What applying the parts of `parts` changes of `project`: the time line's element and sound
 * tracks when the layout preset has tracks (`applyLayoutPresetTracks`: the clips keep their times
 * and cuts and take the layout preset's look; the structure tracks, the sound of the play and the
 * cards and the user's cuts of the play stay; without a tracks part the elements are not touched;
 * each clip takes the theme of the saved clip, the classic theme in the settings' accent), the
 * scenes (their themes too), the thumbnail (whose data it shows stays the project's), the YouTube
 * text and, for an Auto project, Auto's cursor. Of the time line rules a project that exists takes
 * the mix, nothing else: no clip is moved, resized, added, enabled
 * or disabled by them, and the cards' transitions and the fades of their songs stay the user's.
 * The play's picture fades with the cards only on the tracks the layout preset adds, by the
 * transitions the project's cards have; the clips the project had keep their own.
 * Throws a `LayoutPresetApplyError`, having changed nothing, when the tracks cannot be applied.
 * `skins` are the library's skins, which the names of the clips' mod icons are looked up in.
 * `warn` is told what could not be done as the layout preset has it; `inform`, what the tracks'
 * application did (kept keyframes, tracks added and removed). A layout preset that has a theme of
 * version 1 but not all of the parts that carry one pastes it into the clips of the parts it lacks,
 * once, when it goes with the parts applied (see `legacyThemePaste`).
 */
export function projectFromParts(
  given: Readonly<LayoutPresetParts>,
  project: Pick<StudioProject, 'timeline'> &
    Partial<Pick<StudioProject, 'thumbnail' | 'scenes' | 'auto'>>,
  prefs: Pick<Prefs, 'export'>,
  context: EditContext,
  warn: (message: string) => void = (message) => console.warn(message),
  inform: (message: string) => void = () => {},
  skins: readonly SkinInfo[] | null = null,
): Partial<StudioProject> {
  // The classic theme is in the settings' accent, as in a new project.
  const parts = withFollowedAccent(given, prefs.export.accent);
  const missingSkins: string[] = [];
  // The names of skins the library lacks that skin elements have, and the skin they take instead.
  const missingElementSkins: { name: string; play: PlayNumber; used: string }[] = [];
  const change: Partial<StudioProject> = lookFromParts(parts, project.thumbnail, skins, (name) => {
    if (!missingSkins.includes(name)) missingSkins.push(name);
  });
  // The cursor is the project's own when it plays Auto (a replay's project ignores the part).
  if (
    parts.cursor !== undefined &&
    project.auto != null &&
    !sameData(project.auto.cursor, parts.cursor.auto)
  ) {
    change.auto = { ...project.auto, cursor: structuredClone(parts.cursor.auto) };
  }
  let timeline = project.timeline;
  if (parts.timeline !== undefined) {
    const mixed = withRulesMix(timeline, parts.timeline);
    if (!sameData(mixed, timeline)) timeline = mixed;
  }
  if (parts.tracks !== undefined) {
    try {
      // The clips' mod icons are of the library's skins of the names the layout preset has; a
      // skin the library lacks is told once, its clips draw text badges. Without the list of
      // skins nothing is known of them: the clips draw text badges, and nothing is told.
      const named = withSkinIds(
        parts.tracks,
        (name) => skinByName(skins ?? [], name)?.id ?? null,
        shapeOf(timeline),
        context.styles,
      );
      for (const name of skins === null ? [] : named.missing) {
        if (!missingSkins.includes(name)) missingSkins.push(name);
      }
      // A saved skin element with no skin of its own (an older layout preset) takes what the skin
      // part of the same layout preset gives the playfield clips, else the project's own; so does
      // one whose skin the library lacks.
      const given = skins === null ? null : skinFromParts(parts, skins);
      const usedBy = (play: PlayNumber): string =>
        (play === 1 ? given?.skin.seed : given?.skin.secondSeed)?.look.skinId ??
        primaryPlayfieldLook(timeline, play).skinId;
      for (const { name, play } of skins === null ? [] : named.missingElements) {
        missingElementSkins.push({ name, play, used: skinNameIn(skins!, usedBy(play)) });
      }
      const fallbackOf = (seed: PlayfieldSeed | undefined): SkinFallback | undefined =>
        seed && { skinId: seed.look.skinId, ignoreBeatmapSkin: seed.look.ignoreBeatmapSkin };
      const [second] = context.facts.others;
      const skinFallback = fallbackOf(given?.skin.seed);
      const applied = applyLayoutPresetTracks(timeline, named.tracks, {
        appears: context.facts.first.appears,
        styles: context.styles,
        ...(skinFallback === undefined ? {} : { skinFallback }),
        ...(second === undefined || context.players === undefined
          ? {}
          : {
              boxes: boxesBeforeDrawing(context.resolvedRects, timeline),
              two: {
                players: context.players,
                appears: second.facts.appears,
                skinFallback: fallbackOf(given?.skin.secondSeed),
              },
            }),
      });
      // The tracks it added follow the cards as the play's picture does in a new project, by
      // the transitions the project's cards have now. The clips that were there keep theirs.
      timeline = withPlaySideOnTracks(applied.timeline, new Set(applied.addedTracks));
      for (const note of layingNotes(applied)) warn(note);
      for (const note of appliedNotes(applied)) inform(note);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      // Nothing is applied when a part cannot be: the caller changes nothing.
      throw applyError(error.message);
    }
  }
  if (parts.scenes !== undefined) {
    // Every card takes the layout preset's look of its kind, and so does the look of new cards.
    // The cards' backgrounds are clips: they start with what the new styles say, as a new project
    // in this look has them.
    // Their mod icons are of the library's skins of the names the layout preset has.
    const laid = withModIconSkins({ scenes: parts.scenes }, skins);
    for (const name of laid.missing) if (!missingSkins.includes(name)) missingSkins.push(name);
    const scenes = structuredClone(laid.scenes) as ProjectScenes;
    const restyled = applyLayoutPresetScenes(timeline, scenes, cardBackgroundOf);
    if (!sameData(restyled, timeline)) timeline = restyled;
    change.scenes = scenes;
  }
  // A skin the library lacks is told once for the tracks, the cards and the thumbnail together;
  // the tracks' names were told as they were laid (see above).
  for (const name of missingSkins) warn(missingSkinNotice(name));
  missingElementSkins.sort((a, b) => a.play - b.play);
  for (const { name, play, used } of missingElementSkins) {
    const both = missingElementSkins.filter((one) => one.name === name);
    const alike = both.every((one) => one.used === used);
    if (alike && both[0]!.play !== play) continue;
    const notice = missingElementSkinNotice(name, used);
    warn(alike ? notice : ofPlayer(context.players, play, notice));
  }
  const legacy = legacyThemePaste(parts);
  if (legacy !== null) {
    // What the parts that carry a theme do not reach takes the preset's theme.
    const kinds: ('element' | 'scene')[] = [];
    if (legacy.elements) kinds.push('element');
    if (legacy.cards) kinds.push('scene');
    if (kinds.length > 0) timeline = withClipTheme(timeline, legacy.theme, kinds);
    if (legacy.cards && project.scenes !== undefined) {
      change.scenes = Object.fromEntries(
        SCENE_KINDS.map((kind) => [
          kind,
          project.scenes![kind].map((look) => ({ ...look, theme: structuredClone(legacy.theme) })),
        ]),
      ) as ProjectScenes;
    }
    if (legacy.thumbnail && project.thumbnail !== undefined) {
      // The thumbnail was drawn with what its style drew with, whatever this theme says: the
      // theme goes in as an older version's thumbnail has it (`thumbnailWithSetValues`).
      change.thumbnail = thumbnailWithSetValues({
        ...project.thumbnail,
        theme: structuredClone(legacy.theme),
      });
    }
  }
  if (timeline !== project.timeline) change.timeline = timeline;
  return change;
}

/** What the skin part of a layout preset gives a project: what its clips take, and its intro skip. */
export interface SkinGiven {
  /** Copied into every playfield clip and game sound clip (see `withSkinGiven`). */
  readonly seed: PlayfieldSeed;
  /** `seed` of the second of two plays, where the first's is of the first alone. */
  readonly secondSeed?: PlayfieldSeed;
  readonly skipIntro: boolean;
}

/**
 * The skin and gameplay look the skin part of `parts` gives a project (the library's skin of the
 * layout preset's skin name; the default skin when the library has none, then named in
 * `missingSkins`); null for a layout preset without a skin part.
 */
export function skinFromParts(
  parts: Readonly<LayoutPresetParts>,
  skins: readonly SkinInfo[],
): { skin: SkinGiven; missingSkins: string[] } | null {
  if (parts.skin === undefined) return null;
  const seedOf = ({ name, gameplay }: SkinPart): PlayfieldSeed =>
    seedOfSkinPart(skinByName(skins, name)?.id ?? DEFAULT_SKIN_ID, gameplay);
  const [second] = parts.skin.others ?? [];
  return {
    skin: {
      seed: seedOf(parts.skin),
      ...(second === undefined ? {} : { secondSeed: seedOf(second) }),
      skipIntro: parts.skin.gameplay.skipIntro,
    },
    missingSkins: missingSkinsOf(parts.skin, skins),
  };
}

/**
 * {@link skinFromParts} with the skins read from the library when the layout preset has a skin
 * part. Null when it has none, and also when the list cannot be read: that says nothing about the
 * layout preset's skin, so the caller keeps the settings' skin (and has no notice to give).
 */
export async function skinFromPartsOf(
  parts: Readonly<LayoutPresetParts>,
  listSkins: () => Promise<readonly SkinInfo[]>,
): Promise<ReturnType<typeof skinFromParts>> {
  if (parts.skin === undefined) return null;
  const skins = await listSkins().catch((): null => null);
  return skins === null ? null : skinFromParts(parts, skins);
}

/**
 * What applying `skin` changes of `project`: a copy of its values in every playfield clip and game
 * sound clip, once (no clip follows them afterwards), and the intro skip. Nothing for a project it
 * already fits.
 */
export function withSkinGiven(
  project: Pick<StudioProject, 'timeline' | 'skipIntro'>,
  skin: SkinGiven,
): Partial<StudioProject> {
  const { seed, secondSeed } = skin;
  const timeline =
    secondSeed === undefined
      ? withPlayfieldSeed(project.timeline, seed)
      : withPlayfieldSeed(withPlayfieldSeed(project.timeline, seed, 1), secondSeed, 2);
  const change: Partial<StudioProject> = {};
  if (!sameData(timeline, project.timeline)) change.timeline = timeline;
  if (skin.skipIntro !== project.skipIntro) change.skipIntro = skin.skipIntro;
  return change;
}

/** The settings with the part of `parts` the settings keep: the video export settings. */
export function prefsFromParts(parts: Readonly<LayoutPresetParts>, prefs: Prefs): Prefs {
  let next = prefs;
  if (parts.export !== undefined) {
    next = {
      ...next,
      export: {
        ...next.export,
        video: structuredClone(parts.export.video),
        output: { ...next.export.output, fileNameTemplate: parts.export.fileNameTemplate },
      },
    };
  }
  return next;
}

/**
 * `layoutPreset` with the look as it is now (`now`) in place of each part it has; a part the look
 * cannot give now (the skin, while the library's skins cannot be read or the skin is not among
 * them) stays as it was. Only the files its layout still uses stay listed (applying a layout preset
 * drops the options of styles this version does not have, and the files they named with them).
 */
export function layoutPresetSavedTo(
  layoutPreset: Readonly<LayoutPreset>,
  now: Readonly<LayoutPresetParts>,
  assets: readonly LayoutPresetAsset[] = [],
): LayoutPreset {
  const parts: LayoutPresetParts = {};
  for (const part of LAYOUT_PRESET_PARTS) {
    const value = now[part] ?? layoutPreset.parts[part];
    if (Object.hasOwn(layoutPreset.parts, part) && value !== undefined) {
      (parts as Record<string, unknown>)[part] = value;
    }
  }
  // The files the look uses now, and those the layout preset had (for options this version drops).
  const listed = new Map(layoutPreset.assets.map((asset) => [asset.sha256, asset]));
  for (const asset of assets) listed.set(asset.sha256, asset);
  return layoutPresetWithParts(
    {
      ...layoutPreset,
      parts,
      assets: [...listed.values()],
      stylePacks: installedPacksUsedBy(parts),
    },
    LAYOUT_PRESET_PARTS,
  );
}

/** The installed packs the saved clips and scenes of `parts` use (a style that is not installed is left out). */
export function installedPacksUsedBy(parts: Readonly<LayoutPresetParts>): LayoutPresetStylePack[] {
  const used = packStyleIds(parts);
  return installedPacks()
    .filter((pack) => used.has(pack.manifest.id))
    .map((pack) => ({ id: pack.manifest.id, version: pack.manifest.version, sha256: pack.sha256 }));
}

/**
 * A new layout preset called `name` of `parts` packing `assets` (the files its layout uses), made by
 * this version (`appVersion`) now.
 */
export function newLayoutPreset(
  name: string,
  parts: LayoutPresetParts,
  appVersion: string,
  baseLayoutPreset: string | null,
  assets: readonly LayoutPresetAsset[] = [],
  now: Date = new Date(),
): LayoutPreset {
  return {
    format: LAYOUT_PRESET_FORMAT,
    version: LAYOUT_PRESET_FORMAT_VERSION,
    manifest: {
      name,
      author: '',
      createdAt: now.toISOString(),
      appVersion,
      description: null,
      baseLayoutPreset,
    },
    parts,
    assets: assets.map((asset) => ({ ...asset })),
    stylePacks: installedPacksUsedBy(parts),
  };
}
