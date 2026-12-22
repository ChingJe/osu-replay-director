import { BUILTIN_LAYOUT_PRESETS, shapeOfLayoutPreset } from '@ord/core';
import type { BuiltinLayoutPreset, SkinInfo } from '@ord/core';
import {
  backgroundsOfCards,
  behindField,
  cardClipsOf,
  newClipTheme,
  withClipTheme,
} from '@ord/core/edit';
import type { EditContext, EditTimeline } from '@ord/core/edit';
import type { PresetFitter } from '../../layout-presets/fit-preset.ts';
import { withPreset } from '../../layout-presets/preset-on-project.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import { unreadSkinNotes } from '../../project/look-fit.ts';
import { cardBackgroundOf } from '../../project/project.ts';
import type { StudioProject } from '../../project/project.ts';
import type { VerticalMade, VerticalStart } from './file-host.ts';

export interface VerticalStartSource {
  readonly fitter: PresetFitter;
  listSkins(): Promise<readonly SkinInfo[]>;
  prefs(): Pick<Prefs, 'export'>;
  context(): EditContext;
}

/** A results card over the play, with no background clip of its own, darkens what is under it. */
function withBehindResults(timeline: Readonly<EditTimeline>): EditTimeline {
  const result = structuredClone(timeline) as EditTimeline;
  const own = backgroundsOfCards(result);
  for (const card of cardClipsOf(result)) {
    if (card.scene !== 'results' || card.behind !== undefined || own.has(card.id)) continue;
    Object.assign(card, behindField(cardBackgroundOf('results', card)));
  }
  return result;
}

/** The styles and places of `preset`, in the project's own colours; its skins and sounds stay. */
function inPreset(
  { parts: { tracks, scenes } }: Readonly<BuiltinLayoutPreset>,
  { project, notes }: VerticalMade,
  { fitter, prefs, context }: VerticalStartSource,
): VerticalMade {
  const said: string[] = [];
  const on = {
    fitter,
    skins: null,
    prefs: prefs(),
    context: context(),
    warn: (note: string) => void said.push(note),
  };
  const look = { shape: 'vertical' as const, parts: { tracks, scenes } };
  const made = withPreset(look, project, on).project;
  const theme = newClipTheme(project.timeline, on.context.fallbackTheme);
  const timeline = withClipTheme(made.timeline, theme, ['element', 'scene', 'fail']);
  return {
    project: { ...made, timeline: withBehindResults(timeline) },
    notes: [...notes, ...said],
  };
}

/** What a vertical version can start from, the default first. */
export function verticalStarts(
  source: VerticalStartSource,
  presets: readonly Readonly<BuiltinLayoutPreset>[] = BUILTIN_LAYOUT_PRESETS,
): VerticalStart[] {
  const { fitter } = source;
  let skins: readonly SkinInfo[] = [];
  const prepare = async ({ timeline }: StudioProject): Promise<void> => {
    // Only their names are read from the list, for what is told.
    skins = await source.listSkins().catch(() => []);
    await fitter.prepareTimeline(timeline);
  };
  const shrunk = (project: StudioProject): VerticalMade | null => {
    const made = fitter.shrunk(project.timeline, project.scenes, skins);
    if (made === null) return null;
    const { timeline, scenes } = made;
    return { project: { ...project, timeline, scenes }, notes: unreadSkinNotes(made) };
  };
  return [
    ...presets
      .filter((preset) => shapeOfLayoutPreset(preset) === 'vertical')
      .map((preset) => ({
        name: preset.name,
        hint: preset.description,
        prepare,
        make: (project: StudioProject) => {
          const small = shrunk(project);
          return small && inPreset(preset, { ...small, notes: [] }, source);
        },
      })),
    {
      name: 'Shrink this layout',
      hint: 'Scaled down, blurred background',
      prepare,
      make: shrunk,
    },
  ];
}
