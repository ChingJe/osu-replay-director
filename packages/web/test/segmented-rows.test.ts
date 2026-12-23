/// <reference types="node" />
/**
 * A segmented control of an inspector row goes to more lines when its options do not fit side by
 * side, at whatever width the inspector is.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/studio/panel/inspector.css', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

describe('the segmented controls of the inspector’s rows', () => {
  it('wrap their options whether or not the inspector is narrow', () => {
    const rule = /\} \.studio-row > \.segmented, \.studio-row--stack \.segmented \{([^}]*)\}/;
    expect(rule.exec(css)?.[1]).toContain('flex-wrap: wrap;');
    expect(css).not.toContain('flex-wrap: nowrap');
  });
});
