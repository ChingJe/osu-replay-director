/**
 * A text of a card that is tall enough to wrap: a word longer than a line breaks between its
 * characters, so that it stays inside the box the card gives the text.
 */
import { CLASSIC_THEME } from '@ord/core';
import type { SceneElement } from '@ord/core';
import { Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { createElementView } from '../src/scenes/scene-elements.ts';
import { scenePalette } from '../src/scenes/scene-style.ts';

fakeTextMeasuring();

const SIZE = { x: 0, y: 0, width: 200, height: 120 };

function textOf(content: string): Text {
  const element = {
    id: 'note',
    type: 'text',
    rect: SIZE,
    text: content,
    style: { size: 20, weight: 400, colour: 'text', align: 'left', font: 'body' },
    enter: { delayMs: 0, durationMs: 480, effect: 'fade' },
    requires: [],
  } as unknown as SceneElement;
  const view = createElementView(element, SIZE, {
    data: sampleSceneData({ online: false, failed: false }),
    palette: scenePalette(CLASSIC_THEME),
  });
  const label = (view.display as Container).children[0];
  if (!(label instanceof Text)) throw new Error('the text is the first child');
  return label;
}

describe('a card text that wraps', () => {
  it('breaks a word longer than a line between its characters', () => {
    const label = textOf('x'.repeat(60));
    // Each character is 10 px wide here: unbroken, the word is 600 px wide in a box of 200.
    expect(label.style.breakWords).toBe(true);
    expect(label.width).toBeLessThanOrEqual(SIZE.width + 24);
  });

  it('breaks a long word among others, and keeps the whole text inside the box', () => {
    const label = textOf(`one two ${'x'.repeat(60)} three four`);
    expect(label.style.breakWords).toBe(true);
    expect(label.width).toBeLessThanOrEqual(SIZE.width + 24);
  });
});
