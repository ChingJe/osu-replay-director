import { builtinLayoutPresetById } from '@ord/core';
import type { BuiltinLayoutPreset, LayoutPreset, LayoutPresetParts, SkinInfo } from '@ord/core';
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
import type { EditContext, EditTimeline, SceneClip, ThemedClip } from '@ord/core/edit';
import type { PresetFitter } from '../../layout-presets/fit-preset.ts';
import { withPreset } from '../../layout-presets/preset-on-project.ts';
import { readStart } from '../../layout-presets/start-choice.ts';
import type { LayoutPresetSource, ReadStart } from '../../layout-presets/start-choice.ts';
import type { SelectedLayoutPreset } from '../../prefs/prefs-store.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import { unreadSkinNotes } from '../../project/look-fit.ts';
import { cardBackgroundOf, marksThrough } from '../../project/project.ts';
import type { InOut, StudioProject } from '../../project/project.ts';
import type { VerticalMade, VerticalStart, VerticalStarts } from './file-host.ts';

export interface VerticalStartSource {
  readonly fitter: PresetFitter;
  listSkins(): Promise<readonly SkinInfo[]>;
  prefs(): Pick<Prefs, 'export'>;
  context(): EditContext;
}

/** What a layout preset gives a vertical version. */
interface VerticalLook {
  readonly name: string;
  /** The layout preset the project is made with from now on; null: the one it has. */
  readonly layoutPresetId: string | null;
  readonly parts: Required<Pick<LayoutPresetParts, 'tracks' | 'scenes'>>;
  /** The kinds of clips that take the colours of the horizontal project. */
  readonly recoloured: readonly ThemedClip['kind'][];
}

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

/** An element that is put in shows the player as the project's element of its type does in `was`. */
function withPlayerOf(was: Readonly<EditTimeline>, timeline: Readonly<EditTimeline>): EditTimeline {
  const result = structuredClone(timeline) as EditTimeline;
  const own = elementClipsOf(was);
  for (const track of result.video) {
    const before = was.video.find(({ id }) => id === track.id)?.clips ?? [];
    for (const clip of track.clips) {
      if (clip.kind !== 'element' || before.some(({ id }) => id === clip.id)) continue;
      const player = own.find(({ type }) => type === clip.type)?.player;
      if (player !== undefined) clip.player = structuredClone(player);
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
    recoloured: ['element', 'scene', 'fail'],
  };
}

/**
 * The look the user saved, with what it lacks of `rest`. Its elements that draw the skin it was
 * saved with take that of the play, which the horizontal project gives.
 */
function savedLook(
  { manifest, parts }: Readonly<LayoutPreset>,
  layoutPresetId: string,
  rest: VerticalLook,
  { styles }: EditContext,
): VerticalLook {
  const { tracks, scenes, skin } = parts;
  const own = tracks && skin ? withoutSkin(tracks, skin.name, styles) : tracks;
  return {
    name: manifest.name,
    layoutPresetId,
    parts: { tracks: own ?? rest.parts.tracks, scenes: scenes ?? rest.parts.scenes },
    recoloured: rest.recoloured.filter((kind) =>
      kind === 'element' ? tracks === undefined : scenes === undefined,
    ),
  };
}

/** The styles and places of `look`; the skins, the player and the sounds stay the project's. */
function inLook(
  { layoutPresetId, parts, recoloured }: VerticalLook,
  project: StudioProject,
  { fitter, prefs, context }: VerticalStartSource,
  skins: readonly SkinInfo[] | null,
): VerticalMade {
  const notes: string[] = [];
  const on = {
    fitter,
    skins,
    prefs: prefs(),
    context: context(),
    warn: (note: string) => void notes.push(note),
  };
  const made = withPreset({ shape: 'vertical', parts }, project, on).project;
  const theme = newClipTheme(project.timeline, on.context.fallbackTheme);
  const coloured = withClipTheme(made.timeline, theme, recoloured);
  const timeline = withPlayerOf(project.timeline, coloured);
  const behindOf: BehindOf = (card) => ({
    ...cardBackgroundOf('results', card),
    ...parts.scenes.results[0]?.behind,
  });
  return {
    project: {
      ...made,
      ...(layoutPresetId === null ? {} : { layoutPresetId }),
      ...overPlay(timeline, made.inOut, on.context, behindOf),
    },
    notes,
  };
}

/** The vertical form of the look of a project made with `layoutPresetId`. */
function lookOfProject(layoutPresetId: string | null): VerticalLook {
  const preset =
    builtinLayoutPresetById(`${layoutPresetId}-vertical`) ??
    builtinLayoutPresetById('builtin:arc-vertical')!;
  return builtinLook(preset, false);
}

/**
 * What a vertical version can start from: the layout preset `chosen` for it, else the project's
 * look made for it; or the picture smaller.
 */
export function verticalStarts(
  source: VerticalStartSource,
  layoutPresetId: string | null,
  chosen: Exclude<ReadStart, { kind: 'none' }> | null = null,
): readonly VerticalStart[] {
  const { fitter } = source;
  const usual = lookOfProject(layoutPresetId);
  const look = (): VerticalLook => {
    if (chosen === null) return usual;
    return chosen.kind === 'builtin'
      ? builtinLook(chosen.preset, true)
      : savedLook(chosen.preset, chosen.id, usual, source.context());
  };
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
      name: look().name,
      prepare,
      make: (project) => {
        const small = shrunk(project);
        return small && inLook(look(), small.project, source, skins);
      },
    },
    { name: 'Shrink this layout', prepare, make: shrunk },
  ];
}

/** {@link verticalStarts} with the layout preset `selected` read; the notice says why it is not offered. */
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
