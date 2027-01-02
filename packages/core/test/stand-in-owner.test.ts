/** What the clips read of a missing style: its stand-in is of the video's shape and play count. */
import { describe, expect, it } from 'vitest';
import { THUMBNAIL_SIZES } from '../src/api-thumbnail.ts';
import { clipProperties } from '../src/edit/clip-properties.ts';
import { clipPlaces } from '../src/edit/clips.ts';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { clipsShowingPlayer } from '../src/edit/player-clips.ts';
import { styledOwnerOf } from '../src/edit/styled-owner.ts';
import { newThumbnailDesign, thumbnailOwnerOf } from '../src/edit/thumbnail-edit.ts';
import { jobBoardQueries } from '../src/export/job-boards.ts';
import { beatmapFieldsOf } from '../src/scenes/stored-options.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { resolveSceneLooks } from '../src/style-packs/scene-styles.ts';
import { manifestOf, noteStylePack } from '../src/style-packs/theme-reads.ts';
import type { FrameShape } from '../src/styles/reference-frame.ts';
import { shapeOfSize } from '../src/styles/reference-frame.ts';
import { createStyleRegistry, resolveStyle } from '../src/styles/registry.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { CTX } from './edit-ops-fixtures.ts';
import { BOTH, sideBySide } from './two-plays-fixtures.ts';

const MARKS: Readonly<Record<string, Partial<StyleDefinition>>> = {
  'builtin:results.arc': { beatmapFields: ['status'], needs: [], players: [] },
  'builtin:results.arc-pair': { beatmapFields: ['favourites'], needs: [], players: [] },
  'builtin:results.arc-pair-vertical': {
    beatmapFields: ['playCount'],
    needs: ['board'],
    players: ['name'],
  },
};
const STYLES = createStyleRegistry(
  BUILTIN_STYLES.styles.map((style) => ({ ...style, ...MARKS[style.id] })),
);
const GONE = 'example:results.gone';
const OF_TWO = { 'left-play': 'first' };

const video = (shape: FrameShape, options: SceneClip['options']): EditTimeline => {
  const made = sideBySide();
  const card = clipPlaces(made).get('card')!.clip as SceneClip;
  Object.assign(card, { styleId: GONE, options });
  return shape === 'vertical' ? { ...made, shape } : made;
};
const cardOf = (timeline: EditTimeline) => clipPlaces(timeline).get('card')!.clip as SceneClip;
const CASES = [
  ['horizontal', {}, 'builtin:results.arc'],
  ['horizontal', OF_TWO, 'builtin:results.arc-pair'],
  ['vertical', {}, 'builtin:results.arc'],
  ['vertical', OF_TWO, 'builtin:results.arc-pair-vertical'],
] as const;

describe('the stand-in of a missing style', () => {
  it.each(CASES)('of a %s video with the options %j is %s', (shape, options, id) => {
    expect(resolveStyle(STYLES, 'results', GONE, { options, shape }).style?.id).toBe(id);
    const card = cardOf(video(shape, options));
    const shown = beatmapFieldsOf(STYLES, styledOwnerOf(card, shape));
    expect(shown).toEqual(STYLES.get(id)!.beatmapFields);
  });

  it('decides which boards a job asks for', () => {
    for (const [shape, options, id] of CASES) {
      const asked = jobBoardQueries(video(shape, options), shape, STYLES).length > 0;
      expect(asked, `${shape} ${id}`).toBe(id === 'builtin:results.arc-pair-vertical');
    }
  });

  it('decides which clips show the player', () => {
    for (const [shape, options, id] of CASES) {
      const shown = clipsShowingPlayer(video(shape, options), STYLES).map((clip) => clip.id);
      expect(shown.includes('card'), `${shape} ${id}`).toBe(
        id === 'builtin:results.arc-pair-vertical',
      );
    }
  });

  it('decides which beatmap rows a card has, and what its values take', () => {
    const row = clipProperties(STYLES).find((property) => property.id === 'beatmap:playCount')!;
    const context = { ...CTX, styles: STYLES, facts: BOTH };
    for (const [shape, options, id] of CASES) {
      const timeline = video(shape, options);
      const shows = id === 'builtin:results.arc-pair-vertical';
      expect(row.applies(cardOf(timeline), STYLES, shape), `${shape} ${id}`).toBe(shows);
      const edit: TimelineEdit = {
        op: 'setBeatmap',
        clips: ['card'],
        field: 'playCount',
        value: 7,
      };
      const result = applyEdit(timeline, edit, context);
      const typed = result.ok ? cardOf(result.timeline).beatmap?.playCount : undefined;
      expect(typed, `${shape} ${id}`).toBe(shows ? 7 : undefined);
    }
  });

  it('is what the looks of new cards resolve to', () => {
    const look = { styleId: GONE, options: OF_TWO, theme: CLASSIC_THEME };
    const looks = { playerCard: [], beatmapCard: [], results: [look] };
    for (const shape of ['horizontal', 'vertical'] as const) {
      const { scenes } = resolveSceneLooks(looks, STYLES, shape);
      expect(scenes.results[0]!.styleId).toBe(
        shape === 'vertical' ? 'builtin:results.arc-pair-vertical' : 'builtin:results.arc-pair',
      );
    }
  });
});

describe('a theme item set on a card in a missing style', () => {
  // The built-in stand-ins for two plays store the same in both shapes, so the vertical one is
  // given a look whose letters can have an outline.
  const LINED = BUILTIN_STYLES.styles.map((style) => {
    if (style.id !== 'builtin:results.arc-pair-vertical') return style;
    const lined = { ...style };
    noteStylePack(lined, manifestOf(BUILTIN_STYLES.get('builtin:results.arc-vertical')!)!);
    return lined;
  });
  const OUTLINES = createStyleRegistry(LINED);

  it.each(['horizontal', 'vertical'] as const)(
    'of a %s video of two plays is stored as the stand-in draws it',
    (shape) => {
      const edit: TimelineEdit = {
        op: 'setThemeItem',
        clips: ['card'],
        item: 'textOutline',
        value: 0,
      };
      const context = { ...CTX, styles: OUTLINES, facts: BOTH };
      const result = applyEdit(video(shape, OF_TWO), edit, context);
      expect(result.ok).toBe(true);
      const outline = result.ok ? cardOf(result.timeline).theme.text.outline : null;
      expect(outline).toBe(shape === 'vertical' ? 0 : undefined);
    },
  );
});

describe('the thumbnail', () => {
  it('is resolved in the shape of every size it is made in', () => {
    const { shape } = thumbnailOwnerOf(newThumbnailDesign());
    for (const size of THUMBNAIL_SIZES) expect(shapeOfSize(size)).toBe(shape);
  });
});
