import { ELEMENT_TYPE_INFO, builtinLayoutPresetById, isThemeUnedited } from '@ord/core';
import type { BuiltinLayoutPreset, LayoutPresetParts, SceneChoice, SkinInfo } from '@ord/core';
import {
  backgroundsOfCards,
  behindField,
  cardClipsOf,
  elementClipsOf,
  fitTimelineToPlay,
  followPlayOnResults,
  holdsPlay,
  newClipTheme,
  openedOnPlay,
  orderedCardsOf,
  resultsOverPlay,
  timelineEnd,
  withClipTheme,
  withoutSkin,
} from '@ord/core/edit';
import type { EditContext, EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import type { PresetFitter } from '../../layout-presets/fit-preset.ts';
import { layoutPresetIdOf, readLayoutPreset } from '../../layout-presets/layout-preset-library.ts';
import { lookMadeChanges } from '../../layout-presets/look-changes.ts';
import { withPreset } from '../../layout-presets/preset-on-project.ts';
import { readStart } from '../../layout-presets/start-choice.ts';
import type { LayoutPresetSource, ReadStart } from '../../layout-presets/start-choice.ts';
import { selectedLayoutPreset } from '../../prefs/prefs-store.ts';
import type { SelectedLayoutPreset } from '../../prefs/prefs-store.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import { unreadSkinNotes } from '../../project/look-fit.ts';
import type { ShapedParts } from '../../project/look-fit.ts';
import { cardBehindOf, marksThrough } from '../../project/project.ts';
import type { InOut, StudioProject } from '../../project/project.ts';
import { logToApp } from '../../page-log.ts';
import { skinsToName } from '../../skin/absent-skins.ts';
import type { VerticalMade, VerticalStart, VerticalStarts } from './file-host.ts';

export interface VerticalStartSource {
  readonly fitter: PresetFitter;
  listSkins(): Promise<readonly SkinInfo[]>;
  /** A layout preset the user saved. */
  read: LayoutPresetSource;
  prefs(): Prefs;
  context(): EditContext;
}

interface VerticalLook {
  readonly name: string;
  /** Null: the project keeps the one it has. */
  readonly layoutPresetId: string | null;
  readonly parts: Required<Pick<LayoutPresetParts, 'tracks' | 'scenes'>>;
}

type Laying = Omit<Parameters<typeof withPreset>[2], 'warn'>;
type ChosenStart = Exclude<ReadStart, { kind: 'none' }>;
type BehindOf = (card: Readonly<SceneClip>) => ReturnType<typeof cardBehindOf>;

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

/** The sides of a storyboard, where its texts often are, are cut off when it fills the frame. */
function withStoryboardOff(timeline: Readonly<EditTimeline>): EditTimeline {
  const result = structuredClone(timeline) as EditTimeline;
  for (const { clips } of result.video) {
    for (const clip of clips) if (clip.kind === 'storyboard') clip.disabled = true;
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

/** The video from the play's first frame to the end of the results, as far as the user's cut allows it. */
function overPlay(
  timeline: Readonly<EditTimeline>,
  marks: InOut,
  context: EditContext,
  behindOf: BehindOf,
): Pick<StudioProject, 'timeline' | 'inOut'> {
  const ended = resultsOverPlay(timeline, context, behindOf);
  const cards = withStoryboardOff(withBehindResults(ended ?? timeline, behindOf));
  const opened = openedOnPlay(cards, context);
  // As opening its file does: a last bit off would make the saved project a changed one.
  const made = fitTimelineToPlay(opened?.timeline ?? cards, context.facts);
  const taken = opened?.taken ?? 0;
  const out = marks.out !== null && marks.out <= taken ? null : marks.out;
  const map = (time: number): number => Math.max(0, time - taken);
  return { timeline: made, inOut: marksThrough({ ...marks, out }, map, timelineEnd(made)) };
}

function builtinLook(
  { id, name, parts: { tracks, scenes } }: Readonly<BuiltinLayoutPreset>,
  chosen: boolean,
): VerticalLook {
  // What is under the results is known, and darkened, once they are in their place (`overPlay`).
  const results = scenes.results.map(({ behind: _, ...look }) => look);
  return {
    name,
    layoutPresetId: chosen ? id : null,
    parts: { tracks, scenes: { ...scenes, results } },
  };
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
): VerticalMade {
  const notes: string[] = [];
  const warn = (note: string): void => void notes.push(note);
  const made = withPreset({ shape: 'vertical', parts }, project, { ...on, warn }).project;
  const theme = newClipTheme(project.timeline, on.context.fallbackTheme);
  const coloured = withClipTheme(made.timeline, theme, ['element', 'scene', 'fail']);
  const timeline = withOwnOf(horizontal, coloured);
  return {
    project: {
      ...made,
      ...(layoutPresetId === null ? {} : { layoutPresetId }),
      ...overPlay(timeline, made.inOut, on.context, behindIn(timeline, later)),
    },
    notes,
  };
}

/**
 * `usual`, which the horizontal project was made into, in the look the user saved. A track that is locked or a
 * text over a card would keep the horizontal opening, so the look comes after the times are right.
 */
function inSavedLook(
  { id, preset: { parts } }: Extract<ChosenStart, { kind: 'saved' }>,
  usual: VerticalMade,
  horizontal: Readonly<EditTimeline>,
  on: Laying,
): VerticalMade {
  const { tracks, scenes, skin } = parts;
  // The version stays in the skin of the play, and so do the elements that were in the saved one.
  const own = tracks && skin ? withoutSkin(tracks, skin.name, on.context.styles) : tracks;
  const given = { ...(own && { tracks: own }), ...(scenes && { scenes }) };
  const notes = tracks === undefined ? [...usual.notes] : [];
  const warn = (note: string): void => void notes.push(note);
  const made = withPreset({ shape: 'vertical', parts: given }, usual.project, {
    ...on,
    warn,
  }).project;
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

function lookOfProject(layoutPresetId: string | null): VerticalLook {
  const preset =
    builtinLayoutPresetById(`${layoutPresetId}-vertical`) ??
    builtinLayoutPresetById('builtin:arc-vertical')!;
  return builtinLook(preset, false);
}

/** The results cards are made new with the version, so they show the replay, matched once all is in place. */
function followingPlay(made: VerticalMade): VerticalMade {
  const timeline = structuredClone(made.project.timeline) as EditTimeline;
  followPlayOnResults(timeline);
  return { ...made, project: { ...made.project, timeline } };
}

/** The layout preset "Modified" compares a project of `id` with; null when there is none to read. */
async function comparedPreset(
  id: string | null,
  chosen: ChosenStart | null,
  read: LayoutPresetSource,
): Promise<ShapedParts | null> {
  const saved = layoutPresetIdOf(id);
  if (saved === null) return builtinLayoutPresetById(id) ?? null;
  if (chosen?.kind === 'saved' && chosen.id === id) return chosen.preset;
  return read(saved).catch((error: unknown) => {
    logToApp('warn', 'The layout preset of the project could not be read.', error);
    return null;
  });
}

export function verticalStarts(
  source: VerticalStartSource,
  layoutPresetId: string | null,
  chosen: ChosenStart | null = null,
): readonly VerticalStart[] {
  const { fitter } = source;
  const look =
    chosen?.kind === 'builtin' ? builtinLook(chosen.preset, true) : lookOfProject(layoutPresetId);
  let skins: readonly SkinInfo[] | null = null;
  const compared = new Map<string | null, ShapedParts | null>();
  const prepareFor = async (id: string | null, { timeline }: StudioProject): Promise<void> => {
    skins = await source.listSkins().catch(() => null);
    await fitter.prepareTimeline(timeline);
    const preset = await comparedPreset(id, chosen, source.read);
    compared.set(id, preset);
    if (preset) await fitter.prepare(preset, { ...timeline, shape: 'vertical' }, skins ?? []);
  };
  /**
   * `made` with what it differs from its layout preset in, so that it is not told as modified.
   * Null when that layout preset was not prepared (the project changed which it is made with).
   */
  const remembering = (made: VerticalMade): VerticalMade | null => {
    const { layoutPresetId: id, timeline } = made.project;
    const preset = compared.get(id);
    if (preset === undefined) return null;
    if (!preset || !skins) return made;
    const fitted = fitter.partsFor(preset, timeline, skins);
    if (!fitted || fitted.unreadSkins.length > 0) return made;
    const madeChanges = lookMadeChanges(fitted.parts, {
      project: made.project,
      prefs: source.prefs(),
      skins,
      context: source.context(),
      layoutPresets: {
        find: (of) => (layoutPresetIdOf(of) === null ? null : { layoutPreset: preset }),
      },
    });
    return madeChanges ? { ...made, project: { ...made.project, madeChanges } } : made;
  };
  const shrunk = (project: StudioProject): VerticalMade | null => {
    const made = fitter.shrunk(project.timeline, project.scenes, skins ?? []);
    if (made === null) return null;
    const { timeline, scenes } = made;
    return { project: { ...project, timeline, scenes }, notes: unreadSkinNotes(made) };
  };
  const saved = chosen?.kind === 'saved' ? chosen : null;
  return [
    {
      name: saved ? saved.preset.manifest.name : look.name,
      prepare: (project) =>
        prepareFor(saved?.id ?? look.layoutPresetId ?? project.layoutPresetId, project),
      make: (project) => {
        const small = shrunk(project)?.project;
        if (small === undefined) return null;
        const on = { fitter, skins, prefs: source.prefs(), context: source.context() };
        const later = saved?.preset.parts.scenes?.results ?? [];
        const made = inLook(look, small, project.timeline, on, later);
        return remembering(
          followingPlay(saved === null ? made : inSavedLook(saved, made, project.timeline, on)),
        );
      },
    },
    {
      name: 'Shrink this layout',
      prepare: (project) => prepareFor(project.layoutPresetId, project),
      make: (project) => {
        const made = shrunk(project);
        return made && remembering(followingPlay(made));
      },
    },
  ];
}

export async function askedStarts(
  source: Omit<VerticalStartSource, 'read'>,
  layoutPresetId: string | null,
  selected: SelectedLayoutPreset | null,
  read: LayoutPresetSource,
): Promise<VerticalStarts> {
  const chosen = selected === null ? null : await readStart(selected, 'vertical', read);
  const from = { ...source, read };
  if (chosen?.kind !== 'none') {
    return { starts: verticalStarts(from, layoutPresetId, chosen), notice: null };
  }
  return {
    starts: verticalStarts(from, layoutPresetId),
    notice: chosen.told('the look of the 16:9 project is offered instead'),
  };
}

export function studioStarts(
  source: Omit<VerticalStartSource, 'listSkins' | 'read'>,
  layoutPresetId: string | null,
): Promise<VerticalStarts> {
  return askedStarts(
    { ...source, listSkins: skinsToName },
    layoutPresetId,
    selectedLayoutPreset('vertical'),
    readLayoutPreset,
  );
}
