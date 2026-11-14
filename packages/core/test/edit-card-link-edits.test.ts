/**
 * The edits of a card carry the clips linked to it that are level with it (its background and its
 * music) and leave the rest, the gameplay background included, alone.
 */
import { describe, expect, it } from 'vitest';
import { clipOf, idsOf, ok } from './edit-ops-fixtures.ts';
import { cards, everyClip, trackOf } from './edit-card-fixtures.ts';

describe('a card with its background and music', () => {
  it('is deleted with them and leaves the gameplay background where it was', () => {
    const base = cards();
    const done = ok(base, { op: 'delete', clips: ['beatmap-card'], alone: false });
    expect(done.history).toBe(true);
    for (const id of ['beatmap-card', 'background-beatmap-card', 'beatmap-card-music']) {
      expect(everyClip(done.timeline), id).not.toContain(id);
    }
    expect(clipOf(done.timeline, 'background-gameplay')).toEqual(
      clipOf(base, 'background-gameplay'),
    );
    expect(done.timeline.links.some((entry) => entry.clips.includes('beatmap-card'))).toBe(false);
    // Only those three went.
    expect(
      everyClip(base)
        .filter((id) => !everyClip(done.timeline).includes(id))
        .sort(),
    ).toEqual(['background-beatmap-card', 'beatmap-card', 'beatmap-card-music']);
  });

  it('moves its start edge with the clips level with it, and not the gameplay background', () => {
    const base = cards();
    const card = clipOf(base, 'results') as { start: number };
    const done = ok(base, {
      op: 'trim',
      clips: ['results'],
      edge: 'start',
      to: card.start + 1000,
      alone: false,
    });
    for (const id of ['results', 'background-results', 'results-music']) {
      expect((clipOf(done.timeline, id) as { start: number }).start, id).toBeCloseTo(
        card.start + 1000,
        3,
      );
    }
    expect(clipOf(done.timeline, 'background-gameplay')).toEqual(
      clipOf(base, 'background-gameplay'),
    );
  });

  it('is cut at one time with the clips level with it, as one step', () => {
    const base = cards();
    const card = clipOf(base, 'results') as { start: number; duration: number };
    const at = card.start + 2000;
    const done = ok(base, { op: 'split', clips: ['results'], at, alone: false });
    for (const id of ['results', 'background-results', 'results-music']) {
      expect(idsOf(done.timeline, trackOf(done.timeline, id).id), id).toHaveLength(
        idsOf(base, trackOf(base, id).id).length + 1,
      );
    }
    // Nothing else was cut.
    const cut = everyClip(done.timeline).length - everyClip(base).length;
    expect(cut).toBe(3);
    expect(clipOf(done.timeline, 'background-gameplay')).toEqual(
      clipOf(base, 'background-gameplay'),
    );
  });
});
