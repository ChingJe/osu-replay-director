// What the tests of the style folders share: draft packs of a made-up folder, and a studio state
// with one combo clip that edits against the styles the page has now.
import { validateStylePack, builtinSceneLooks } from '@ord/core';
import type { InstalledStylePack } from '@ord/core';
import { nextTurn } from '../../../test-support/timing.ts';
import { elementClipsOf, onePlay } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { StudioState } from '../src/project/studio-state.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { FACTS, SKIN_LOOK, STYLE_CONTEXT, newTimeline, withElement } from './project-fixtures.ts';

/** A pack of a style folder's version: `id` is a draft id, `sha` one hex digit that tells packs apart. */
export function draftPack(
  id: string,
  sha: string,
  type: 'combo' | 'thumbnail' | 'results' = 'combo',
  params: readonly Record<string, unknown>[] = [],
): InstalledStylePack {
  const checked = validateStylePack(
    {
      format: 'osu-replay-director/style',
      formatVersion: 1,
      id,
      type,
      name: 'Mine',
      version: '1.0.0',
      author: 'example',
      license: 'CC0-1.0',
      box:
        type === 'thumbnail'
          ? { width: 1280, height: 720, resize: 'scale' }
          : { width: 200, height: 100, resize: 'scale' },
      place: type === 'combo' ? { x: 24, y: 960 } : { x: 0, y: 0 },
      ...(params.length > 0 ? { params } : {}),
      root: [{ type: 'rect', id: 'fill', width: 200, height: 100, fill: '#ffffff' }],
    },
    ['style.json'],
  );
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
  return { sha256: sha.repeat(64), manifest: checked.pack.manifest, needs: checked.pack.needs };
}

/** A studio state with one combo clip, whose edits read the styles the page has now. */
export function stateWithClip() {
  const made = withElement(newTimeline(), 'combo');
  const project: StudioProject = {
    scenes: builtinSceneLooks(),
    timeline: made.timeline,
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: { styleId: 'builtin:thumbnail.arc', options: {} } as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
  const state = new StudioState(project, () => ({
    ...STYLE_CONTEXT,
    styles: currentStyles(),
    facts: onePlay(FACTS),
    frameMs: 1000 / 60,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
  }));
  return { state, id: made.id };
}

/** The style of the clip `id` of the committed project. */
export const styleOf = (state: StudioState, id: string): string =>
  elementClipsOf(state.committed.timeline).find((clip) => clip.id === id)!.styleId;

/**
 * Lets what the follower does with promises only (the answers of a port that is not held back, the
 * loading of drafts without files) run to its end: the event loop turns until nothing is left.
 */
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) await nextTurn();
}
