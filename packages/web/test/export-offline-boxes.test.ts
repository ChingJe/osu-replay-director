/**
 * The boxes of the elements whose file is missing: they have no part in the export, but their
 * clips draw the placeholder and sit in a group, so the plan needs their box.
 */
import { describe, expect, it } from 'vitest';
import { defaultLayout, jobElements } from '@ord/core';
import type { LayoutRect, PlacedElement } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, buildEditTimeline, framePlanAt } from '@ord/core/edit';
import type { EditTimeline, ElementClip, PlayFacts, VideoGroup } from '@ord/core/edit';
import { ADDED_ELEMENT_BOX, styleDefaultBox } from '../src/render/hud/hud-styles.ts';

const SHA = 'a'.repeat(64);
const FACTS: PlayFacts = {
  play: { start: 0, end: 60_000, failTime: null, clockRate: 1 },
  previewTime: null,
  songLength: 120_000,
  appears: {},
};

function picture(extra: Partial<PlacedElement> = {}): PlacedElement {
  return {
    id: 'lost-picture',
    type: 'image',
    styleId: 'builtin:image.plain',
    options: { file: SHA, fit: 'contain' },
    rect: { x: 300, y: 200, width: 640, height: 360 },
    anchor: 'auto',
    rotation: 0,
    opacity: 1,
    locked: false,
    name: null,
    visible: true,
    scenes: ['gameplay'],
    ...extra,
  };
}

describe('styleDefaultBox', () => {
  it('gives the box the style puts an element with no rectangle of its own in', () => {
    for (const type of ['image', 'video', 'text'] as const) {
      const style = { image: 'plain', video: 'plain', text: 'plain' }[type];
      const element = picture({ type, styleId: `builtin:${type}.${style}`, rect: null });
      expect(styleDefaultBox(element)).toEqual(ADDED_ELEMENT_BOX);
    }
    // A copy: the caller may not change the style's.
    const box = styleDefaultBox(picture())!;
    box.x += 1;
    expect(styleDefaultBox(picture())).toEqual(ADDED_ELEMENT_BOX);
  });
});

describe('a group around an element with a missing file', () => {
  /** The time line with the picture's clip having no rectangle of its own, in a group that is scaled. */
  function grouped(): { timeline: EditTimeline; clip: ElementClip } {
    const layout = defaultLayout();
    const element = picture();
    layout.elements.push(element);
    const timeline = buildEditTimeline({
      rules: DEFAULT_TIMELINE_RULES,
      layout,
      tracks: null,
      facts: FACTS,
    });
    const track = timeline.video.find((candidate) =>
      candidate.clips.some((clip) => clip.kind === 'element' && clip.elementId === element.id),
    )!;
    const clip = track.clips.find(
      (candidate): candidate is ElementClip => candidate.kind === 'element',
    )!;
    clip.transform.rect = null;
    const group: VideoGroup = {
      id: 'folder',
      kind: 'video',
      name: 'Folder',
      collapsed: false,
      locked: false,
      hidden: false,
      disabled: false,
      priority: null,
      adjust: {
        pivot: null,
        opacity: { value: 1, keys: [] },
        position: { value: [0, 0], keys: [] },
        scale: { value: 0.5, keys: [] },
        rotation: { value: 0, keys: [] },
      },
    };
    timeline.groups.push(group);
    track.group = group.id;
    return { timeline, clip };
  }

  function planFor(timeline: EditTimeline, clip: ElementClip, boxes: Map<string, LayoutRect>) {
    const layout = defaultLayout();
    layout.elements.push(picture());
    const input = {
      timeline,
      facts: FACTS,
      frameMs: 1000 / 60,
      preview: false,
      offline: new Map([[SHA, 'cam.png']]),
      elements: jobElements(layout, [{ sha256: SHA, type: 'png', name: 'cam.png' }]),
      resolvedRects: boxes,
      range: null,
    };
    const t = clip.start + 500;
    return framePlanAt(input, t, t);
  }

  it('cannot take the group’s pivot without a box for the element', () => {
    const { timeline, clip } = grouped();
    expect(() => planFor(timeline, clip, new Map())).toThrow(RangeError);
  });

  it('draws the placeholder in the style’s box, the pivot taken from it', () => {
    const { timeline, clip } = grouped();
    const boxes = new Map([[clip.elementId, styleDefaultBox(picture({ rect: null }))!]]);
    const plan = planFor(timeline, clip, boxes);
    const layer = plan.layers.find(
      (candidate) => candidate.kind === 'element' && candidate.elementId === clip.elementId,
    );
    expect(layer).toMatchObject({ offline: { fileName: 'cam.png' } });
    // The centre of the box: the only member of the group.
    expect(layer!.kind === 'element' && layer!.placement.group).toMatchObject({
      pivot: [
        ADDED_ELEMENT_BOX.x + ADDED_ELEMENT_BOX.width / 2,
        ADDED_ELEMENT_BOX.y + ADDED_ELEMENT_BOX.height / 2,
      ],
      scale: 0.5,
    });
  });
});
