import { ELEMENT_TYPE_INFO, builtinLayoutPresetById, isThemeUnedited } from '@ord/core';
import type { BuiltinLayoutPreset, LayoutPresetParts, SkinInfo } from '@ord/core';
import {
  backgroundsOfCards,
  behindField,
  cardClipsOf,
  elementClipsOf,
  fitTimelineToPlay,
  holdsPlay,
  newClipTheme,
  openedOnPlay,
  resultsOverPlay,
  timelineEnd,
  withClipTheme,
  withoutSkin,
} from '@ord/core/edit';
import type { EditContext, EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import { call } from '../../ipc.ts';
import type { PresetFitter } from '../../layout-presets/fit-preset.ts';
import { readLayoutPreset } from '../../layout-presets/layout-preset-library.ts';
import { withPreset } from '../../layout-presets/preset-on-project.ts';
import { readStart } from '../../layout-presets/start-choice.ts';
import type { LayoutPresetSource, ReadStart } from '../../layout-presets/start-choice.ts';
import { selectedLayoutPreset } from '../../prefs/prefs-store.ts';
import type { SelectedLayoutPreset } from '../../prefs/prefs-store.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import { unreadSkinNotes } from '../../project/look-fit.ts';
import { cardBackgroundOf, marksThrough } from '../../project/project.ts';
import type { InOut, StudioProject } from '../../project/project.ts';
import { withAwaySkins } from '../../skin/absent-skins.ts';
import type { VerticalMade, VerticalStart, VerticalStarts } from './file-host.ts';

export interface VerticalStartSource {
  readonly fitter: PresetFitter;
  listSkins(): Promise<readonly SkinInfo[]>;
  prefs(): Pick<Prefs, 'export'>;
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
type BehindOf = (card: Readonly<SceneClip>) => ReturnType<typeof cardBackgroundOf>;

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

function inLook(
  { layoutPresetId, parts }: VerticalLook,
  project: StudioProject,
  horizontal: Readonly<EditTimeline>,
  on: Laying,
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
      ...overPlay(timeline, made.inOut, on.context, (card) => cardBackgroundOf('results', card)),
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

export function verticalStarts(
  source: VerticalStartSource,
  layoutPresetId: string | null,
  chosen: ChosenStart | null = null,
): readonly VerticalStart[] {
  const { fitter } = source;
  const look =
    chosen?.kind === 'builtin' ? builtinLook(chosen.preset, true) : lookOfProject(layoutPresetId);
  let skins: readonly SkinInfo[] | null = null;
  const prepare = async ({ timeline }: StudioProject): Promise<void> => {
    skins = await source.listSkins().catch(() => null);
    await fitter.prepareTimeline(timeline);
  };
  const shrunk = (project: StudioProject): VerticalMade | null => {
    const made = fitter.shrunk(project.timeline, project.scenes, skins ?? []);
    if (made === null) return null;
    const { timeline, scenes } = made;
    return { project: { ...project, timeline, scenes }, notes: unreadSkinNotes(made) };
  };
  return [
    {
      name: chosen?.kind === 'saved' ? chosen.preset.manifest.name : look.name,
      prepare,
      make: (project) => {
        const small = shrunk(project)?.project;
        if (small === undefined) return null;
        const on = { fitter, skins, prefs: source.prefs(), context: source.context() };
        const made = inLook(look, small, project.timeline, on);
        return chosen?.kind === 'saved' ? inSavedLook(chosen, made, project.timeline, on) : made;
      },
    },
    { name: 'Shrink this layout', prepare, make: shrunk },
  ];
}

export async function askedStarts(
  source: VerticalStartSource,
  layoutPresetId: string | null,
  selected: SelectedLayoutPreset | null,
  read: LayoutPresetSource,
): Promise<VerticalStarts> {
  const chosen = selected === null ? null : await readStart(selected, 'vertical', read);
  if (chosen?.kind !== 'none') {
    return { starts: verticalStarts(source, layoutPresetId, chosen), notice: null };
  }
  return {
    starts: verticalStarts(source, layoutPresetId),
    notice: chosen.told('the look of the 16:9 project is offered instead'),
  };
}

export function studioStarts(
  source: Omit<VerticalStartSource, 'listSkins'>,
  layoutPresetId: string | null,
): Promise<VerticalStarts> {
  const listSkins = async (): Promise<readonly SkinInfo[]> =>
    withAwaySkins(await call('library.listSkins', {}));
  return askedStarts(
    { ...source, listSkins },
    layoutPresetId,
    selectedLayoutPreset('vertical'),
    readLayoutPreset,
  );
}
