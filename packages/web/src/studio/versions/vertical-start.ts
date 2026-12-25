import { ELEMENT_TYPE_INFO, builtinLayoutPresetById, isThemeUnedited } from '@ord/core';
import type { BuiltinLayoutPreset, LayoutPresetParts, SceneChoice, SkinInfo } from '@ord/core';
import {
  backgroundsOfCards,
  behindField,
  cardClipsOf,
  elementClipsOf,
  fitTimelineToPlay,
  followPlayOnResults,
  handedOver,
  holdsPlay,
  newClipTheme,
  openedOnPlay,
  orderedCardsOf,
  resultsOverPlay,
  timelineEnd,
  withClipTheme,
  withoutSkin,
  HORIZONTAL_PLAYFIELD,
  verticalTimeline,
  withoutUncarried,
} from '@ord/core/edit';
import type {
  EditContext,
  EditTimeline,
  ElementClip,
  SceneClip,
  VerticalContext,
} from '@ord/core/edit';
import { layoutPresetIdOf, readLayoutPreset } from '../../layout-presets/layout-preset-library.ts';
import { lookMadeChanges } from '../../layout-presets/look-changes.ts';
import { withPreset } from '../../layout-presets/preset-on-project.ts';
import { readStart } from '../../layout-presets/start-choice.ts';
import type { LayoutPresetSource, ReadStart } from '../../layout-presets/start-choice.ts';
import { selectedLayoutPreset } from '../../prefs/prefs-store.ts';
import type { SelectedLayoutPreset } from '../../prefs/prefs-store.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { ShapedParts } from '../../project/look-fit.ts';
import { cardBehindOf, marksThrough } from '../../project/project.ts';
import type { InOut, StudioProject } from '../../project/project.ts';
import { stylePlaceOf, styleDefaultBox } from '../../render/hud/hud-styles.ts';
import { skinsToName } from '../../skin/absent-skins.ts';
import type { AskedVerticalStart, VerticalMade, VerticalStart } from './file-host.ts';

export interface VerticalStartSource {
  listSkins(): Promise<readonly SkinInfo[]>;
  prefs(): Prefs;
  context(): EditContext;
}

interface VerticalLook {
  readonly name: string;
  readonly layoutPresetId: string;
  readonly parts: Required<Pick<LayoutPresetParts, 'tracks' | 'scenes'>>;
}

type Laying = Omit<Parameters<typeof withPreset>[2], 'warn'>;
type ChosenStart = Exclude<ReadStart, { kind: 'none' }>;
type BehindOf = (card: Readonly<SceneClip>) => ReturnType<typeof cardBehindOf>;
type Tracks = VerticalLook['parts']['tracks'];

/** The time line of a horizontal project, turned for a vertical one. */
function turnedVertical(
  timeline: Readonly<EditTimeline>,
  styles: VerticalContext['styles'],
): EditTimeline {
  const context: VerticalContext = {
    styles,
    placeOf: stylePlaceOf,
    boxOf: (clip) => styleDefaultBox(clip, 'horizontal'),
    verticalBoxOf: (clip) => styleDefaultBox(clip, 'vertical'),
    playfield: HORIZONTAL_PLAYFIELD,
  };
  return verticalTimeline(timeline, context);
}

/** `timeline` with the elements of the horizontal video that `tracks` does not take left out. */
function carriedInto(
  timeline: Readonly<EditTimeline>,
  tracks: Tracks,
  { facts, styles }: EditContext,
  among?: ReadonlySet<string>,
): EditTimeline {
  return withoutUncarried(timeline, tracks, { appears: facts.appears, styles }, among);
}

/** A results card over the play, with no background clip of its own, darkens what is under it. */
function withBehindResults(timeline: Readonly<EditTimeline>, behindOf: BehindOf): EditTimeline {
  const result = structuredClone(timeline) as EditTimeline;
  const own = backgroundsOfCards(result);
  const over = { ...result, video: result.video.filter((track) => !holdsPlay(track)) };
  for (const card of cardClipsOf(over)) {
    if (card.scene !== 'results' || card.behind !== undefined || own.has(card.id)) continue;
    Object.assign(card, behindField(behindOf(card)));
  }
  return result;
}

function withOwnOf(was: Readonly<EditTimeline>, timeline: Readonly<EditTimeline>): EditTimeline {
  const result = structuredClone(timeline) as EditTimeline;
  const all = elementClipsOf(was);
  for (const track of result.video) {
    const there = elementClipsOf({ video: was.video.filter(({ id }) => id === track.id) });
    for (const clip of elementClipsOf({ video: [track] })) {
      const same = (other: Readonly<ElementClip>): boolean => other.type === clip.type;
      const own = there.find((other) => other.id === clip.id && same(other));
      const { player, rows } = own ?? there.find(same) ?? all.find(same) ?? {};
      if (player !== undefined) clip.player = structuredClone(player);
      if (rows !== undefined) clip.rows = structuredClone(rows);
      if (own && ELEMENT_TYPE_INFO[clip.type].userAdded && !isThemeUnedited(own.theme)) {
        clip.theme = structuredClone(own.theme);
      }
    }
  }
  return result;
}

/** The video made with a look, and the card that opens it over the play; null when none does. */
type Opened = VerticalMade & { readonly card: string | null };

/** The video from the play's first frame to the end of the results, as far as the user's cut allows it. */
function overPlay(
  timeline: Readonly<EditTimeline>,
  marks: InOut,
  context: EditContext,
  behindOf: BehindOf,
): Pick<StudioProject, 'timeline' | 'inOut'> & Pick<Opened, 'card'> {
  const ended = resultsOverPlay(timeline, context, behindOf);
  const cards = withBehindResults(ended ?? timeline, behindOf);
  const opened = openedOnPlay(cards, context);
  // As opening its file does: a last bit off would make the saved project a changed one.
  const made = fitTimelineToPlay(opened?.timeline ?? cards, context.facts);
  const taken = opened?.taken ?? 0;
  const out = marks.out !== null && marks.out <= taken ? null : marks.out;
  const map = (time: number): number => Math.max(0, time - taken);
  const inOut = marksThrough({ ...marks, out }, map, timelineEnd(made));
  return { timeline: made, inOut, card: opened?.card ?? null };
}

function builtinLook({
  id,
  name,
  parts: { tracks, scenes },
}: Readonly<BuiltinLayoutPreset>): VerticalLook {
  // What is under the results is known, and darkened, once they are in their place (`overPlay`).
  const results = scenes.results.map(({ behind: _, ...look }) => look);
  return { name, layoutPresetId: id, parts: { tracks, scenes: { ...scenes, results } } };
}

/**
 * What each results card of `timeline` does to the play under it: as its style says, or that of
 * the look of `later` which the card takes afterwards.
 */
function behindIn(
  timeline: Readonly<EditTimeline>,
  later: readonly Readonly<SceneChoice>[],
): BehindOf {
  const order = orderedCardsOf(timeline, 'results').map(({ id }) => id);
  return (card) => {
    const look = later[Math.min(order.indexOf(card.id), later.length - 1)];
    return cardBehindOf('results', look ?? card, 'vertical');
  };
}

function inLook(
  { layoutPresetId, parts }: VerticalLook,
  project: StudioProject,
  horizontal: Readonly<EditTimeline>,
  on: Laying,
  later: readonly Readonly<SceneChoice>[],
): Opened {
  const notes: string[] = [];
  const warn = (note: string): void => void notes.push(note);
  const made = withPreset({ shape: 'vertical', parts }, project, { ...on, warn });
  const theme = newClipTheme(project.timeline, on.context.fallbackTheme);
  const coloured = withClipTheme(made.timeline, theme, ['element', 'scene', 'fail']);
  const timeline = withOwnOf(horizontal, coloured);
  const { card, ...over } = overPlay(timeline, made.inOut, on.context, behindIn(timeline, later));
  return { project: { ...made, layoutPresetId, ...over }, notes, card };
}

/**
 * `usual`, which the horizontal project was made into, in the look the user saved. A track that is locked or a
 * text over a card would keep the horizontal opening, so the look comes after the times are right.
 */
function inSavedLook(
  { id, preset: { parts } }: Extract<ChosenStart, { kind: 'saved' }>,
  usual: VerticalMade,
  horizontal: Readonly<EditTimeline>,
  carried: ReadonlySet<string>,
  on: Laying,
): VerticalMade {
  const { tracks, scenes, skin } = parts;
  // The version stays in the skin of the play, and so do the elements that were in the saved one.
  const own = tracks && skin ? withoutSkin(tracks, skin.name, on.context.styles) : tracks;
  const given = { ...(own && { tracks: own }), ...(scenes && { scenes }) };
  const notes = tracks === undefined ? [...usual.notes] : [];
  const warn = (note: string): void => void notes.push(note);
  const under = own && carriedInto(usual.project.timeline, own, on.context, carried);
  const project = { ...usual.project, ...(under && { timeline: under }) };
  const made = withPreset({ shape: 'vertical', parts: given }, project, { ...on, warn });
  const timeline = withOwnOf(horizontal, made.timeline);
  return {
    project: {
      ...made,
      layoutPresetId: id,
      timeline: fitTimelineToPlay(timeline, on.context.facts),
    },
    notes,
  };
}

/** The built-in vertical form of the project's layout preset. */
function lookOfProject(layoutPresetId: string | null): BuiltinLayoutPreset {
  return (
    builtinLayoutPresetById(`${layoutPresetId}-vertical`) ??
    builtinLayoutPresetById('builtin:arc-vertical')!
  );
}

/** The results cards are made new with the version, so they show the replay, matched once all is in place. */
function followingPlay(made: VerticalMade): VerticalMade {
  const timeline = structuredClone(made.project.timeline) as EditTimeline;
  followPlayOnResults(timeline);
  return { ...made, project: { ...made.project, timeline } };
}

/** The opening card and the elements in step, in whatever look they ended up with. */
function inStep(made: VerticalMade, card: string | null, context: EditContext): VerticalMade {
  if (card === null) return made;
  const boxOf = (clip: Readonly<ElementClip>) => styleDefaultBox(clip, 'vertical');
  const timeline = handedOver(made.project.timeline, context, card, boxOf);
  return {
    ...made,
    project: { ...made.project, timeline: fitTimelineToPlay(timeline, context.facts) },
  };
}

export function verticalStart(
  source: VerticalStartSource,
  layoutPresetId: string | null,
  chosen: ChosenStart | null = null,
): VerticalStart {
  const saved = chosen?.kind === 'saved' ? chosen : null;
  const builtin = chosen?.kind === 'builtin' ? chosen.preset : lookOfProject(layoutPresetId);
  const look = builtinLook(builtin);
  /** The layout preset "Modified" compares the version with. */
  const compared: ShapedParts = saved?.preset ?? builtin;
  let skins: readonly SkinInfo[] | null = null;
  /** `made` with what it differs from its layout preset in, so that it is not told as modified. */
  const remembering = (made: VerticalMade): VerticalMade => {
    if (!skins) return made;
    const madeChanges = lookMadeChanges(compared.parts, {
      project: made.project,
      prefs: source.prefs(),
      skins,
      context: source.context(),
      layoutPresets: {
        find: (of) => (layoutPresetIdOf(of) === null ? null : { layoutPreset: compared }),
      },
    });
    return madeChanges ? { ...made, project: { ...made.project, madeChanges } } : made;
  };
  return {
    name: saved ? saved.preset.manifest.name : look.name,
    prepare: async () => {
      skins = await source.listSkins().catch(() => null);
    },
    make: (project) => {
      const context = source.context();
      const turned = turnedVertical(project.timeline, context.styles);
      const timeline = carriedInto(turned, look.parts.tracks, context);
      const carried = new Set(elementClipsOf(timeline).map(({ id }) => id));
      const on = { skins, prefs: source.prefs(), context };
      const later = saved?.preset.parts.scenes?.results ?? [];
      const { card, ...made } = inLook(look, { ...project, timeline }, project.timeline, on, later);
      const styled =
        saved === null ? made : inSavedLook(saved, made, project.timeline, carried, on);
      return remembering(followingPlay(inStep(styled, card, context)));
    },
  };
}

export async function askedStart(
  source: VerticalStartSource,
  layoutPresetId: string | null,
  selected: SelectedLayoutPreset | null,
  read: LayoutPresetSource,
): Promise<AskedVerticalStart> {
  const chosen = selected === null ? null : await readStart(selected, 'vertical', read);
  if (chosen?.kind !== 'none') {
    return { start: verticalStart(source, layoutPresetId, chosen), notice: null };
  }
  return {
    start: verticalStart(source, layoutPresetId),
    notice: chosen.told('the look of the 16:9 project is used instead'),
  };
}

export function studioStart(
  source: Omit<VerticalStartSource, 'listSkins'>,
  layoutPresetId: string | null,
): Promise<AskedVerticalStart> {
  return askedStart(
    { ...source, listSkins: skinsToName },
    layoutPresetId,
    selectedLayoutPreset('vertical'),
    readLayoutPreset,
  );
}
