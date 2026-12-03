/**
 * The switch that links a picture's fades with its sounds: it names the sounds, never the other
 * picture a card shares its link with (the background under it), and is not shown when the link
 * has no sound for the picture to follow.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '@ord/core';
import { describe, expect, it, vi } from 'vitest';
import { buildEditTimeline, DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { FACTS } from './project-fixtures.ts';

// No page here: a row is its children, and the switch is its label.
vi.mock('../src/dom.ts', () => ({
  el: (_tag: string, _options: unknown, children: unknown[] = []) => ({ children }),
}));
vi.mock('../src/ui/switch.ts', () => ({
  createSwitch: (options: { label: string }) => ({ label: options.label }),
}));

function context(timeline: EditTimeline): PanelContext {
  return {
    state: { timeline, edit: vi.fn() },
    elements: new Map(),
  } as unknown as PanelContext;
}

const label = (rows: unknown[]): string =>
  (rows[0] as { children: { label: string }[] } | undefined)?.children[0]?.label ?? '';

const { linkFadesRow } = await import('../src/studio/panel/clip-fades.ts');

describe('the switch that links the fades of a picture and its sounds', () => {
  const built = (): EditTimeline =>
    buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: structuredClone(DEFAULT_TIMELINE_RULES),
      tracks: DEFAULT_PRESET_TRACKS,
      facts: FACTS,
    });

  it('names the music of a card, not its background', () => {
    const rows = linkFadesRow(context(built()), 'results');
    expect(label(rows)).toContain('Link fades with');
    expect(label(rows)).not.toContain('2 linked clips');
  });

  it('is not shown for a card whose link holds only a background', () => {
    const timeline = built();
    const link = timeline.links.find((entry) => entry.clips.includes('results'))!;
    link.clips = link.clips.filter((id) => id !== 'results-music');
    expect(linkFadesRow(context(timeline), 'results')).toEqual([]);
    // The background itself, linked to the card only, has nothing to follow either.
    expect(linkFadesRow(context(timeline), 'background-results')).toEqual([]);
  });

  it('is shown for the music, which follows its card and not the background', () => {
    const named = label(linkFadesRow(context(built()), 'results-music'));
    expect(named).toContain('Link fades with');
    expect(named).not.toContain('2 linked clips');
  });

  it('is not shown for a background, which takes no part in a fade link', () => {
    expect(linkFadesRow(context(built()), 'background-results')).toEqual([]);
  });
});
