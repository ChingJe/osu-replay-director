/**
 * A card is linked to the background under it and to its music (when it has some). Fades follow
 * only between a picture and its sounds, so a card's fade leaves its background alone.
 */
import { describe, expect, it } from 'vitest';
import { ok, refused } from './edit-ops-fixtures.ts';
import { cards, fades, trackOf } from './edit-card-fixtures.ts';

describe("a card's fade", () => {
  it('follows its music and leaves the background under it alone', () => {
    const base = cards();
    const backgroundFades = fades(base, 'background-results');
    const done = ok(base, {
      op: 'setClip',
      clip: 'results',
      patch: { fadeInMs: 700 },
      alone: false,
    });
    expect(fades(done.timeline, 'results')[0]).toBe(700);
    // The card's music is its sound: it follows.
    expect(fades(done.timeline, 'results-music')[0]).toBe(700);
    // The background is another picture: it does not.
    expect(fades(done.timeline, 'background-results')).toEqual(backgroundFades);
    expect(done.label).not.toMatch(/not linked/);
  });

  it('is not blocked by a locked Background track', () => {
    const base = cards();
    trackOf(base, 'background-results').locked = true;
    const done = ok(base, {
      op: 'setClip',
      clip: 'results',
      patch: { fadeOutMs: 400 },
      alone: false,
    });
    expect(fades(done.timeline, 'results')[1]).toBe(400);
    expect(fades(done.timeline, 'results-music')[1]).toBe(400);
    expect(trackOf(done.timeline, 'background-results').locked).toBe(true);
  });

  it("leaves the background alone when the music's fade changes, even on a locked Background track", () => {
    const base = cards();
    trackOf(base, 'background-results').locked = true;
    const backgroundFades = fades(base, 'background-results');
    const done = ok(base, {
      op: 'setClip',
      clip: 'results-music',
      patch: { fadeInMs: 650 },
      alone: false,
    });
    expect(fades(done.timeline, 'results-music')[0]).toBe(650);
    // The card is the music's picture: it follows. The background does not.
    expect(fades(done.timeline, 'results')[0]).toBe(650);
    expect(fades(done.timeline, 'background-results')).toEqual(backgroundFades);
  });

  it('gives a background no fade link of its own', () => {
    const base = cards();
    const done = ok(base, {
      op: 'setClip',
      clip: 'background-results',
      patch: { fadeInMs: 200 },
      alone: false,
    });
    expect(fades(done.timeline, 'background-results')[0]).toBe(200);
    expect(fades(done.timeline, 'results')).toEqual(fades(base, 'results'));
    expect(fades(done.timeline, 'results-music')).toEqual(fades(base, 'results-music'));
  });

  it('changes only the card when it has no music, without saying anything is not linked', () => {
    const base = cards();
    // The player card has no music with the default rules' intro, and does here too: take it out.
    const plain = structuredClone(base);
    const link = plain.links.find((entry) => entry.clips.includes('beatmap-card'))!;
    link.clips = link.clips.filter((id) => id !== 'beatmap-card-music');
    const done = ok(plain, {
      op: 'setClip',
      clip: 'beatmap-card',
      patch: { fadeInMs: 300 },
      alone: false,
    });
    expect(fades(done.timeline, 'beatmap-card')[0]).toBe(300);
    expect(fades(done.timeline, 'background-beatmap-card')).toEqual(
      fades(base, 'background-beatmap-card'),
    );
    expect(done.label).not.toMatch(/not linked/);
  });

  it('does not link the fades of a card and a background that have no sound between them', () => {
    const plain = structuredClone(cards());
    const link = plain.links.find((entry) => entry.clips.includes('beatmap-card'))!;
    link.clips = link.clips.filter((id) => id !== 'beatmap-card-music');
    expect(
      refused(plain, { op: 'setLinkFades', link: link.id, linked: true, from: 'beatmap-card' }),
    ).toMatch(/cannot follow/);
  });
});
