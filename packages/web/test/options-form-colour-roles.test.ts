/**
 * The choices of a colour option name the theme they are of: a clip's or the thumbnail's own.
 */
import { describe, expect, it } from 'vitest';
import { hexColourOf } from '../src/ui/colour-pair.ts';
import { colourRoles } from '../src/ui/options-form.ts';

describe('the theme roles a colour option offers', () => {
  it('are those of the clip for a clip’s style', () => {
    const tips = colourRoles('clip').map((role) => role.tip);
    expect(tips).toEqual([
      'This clip’s accent colour',
      'This clip’s text colour',
      'This clip’s muted colour',
      'This clip’s surface colour',
      'A colour of your own',
    ]);
  });

  it('are those of the thumbnail for the thumbnail’s style', () => {
    const roles = colourRoles('thumbnail');
    expect(roles.map((role) => role.value)).toEqual([
      'accent',
      'text',
      'muted',
      'surface',
      'custom',
    ]);
    for (const role of roles.slice(0, 4)) expect(role.tip).toMatch(/^This thumbnail’s /);
  });
});

describe('the text of a fixed colour', () => {
  it('is #rgb, #rrggbb or, for an option, #rrggbbaa, and comes out in lower case', () => {
    expect(hexColourOf('#ABC')).toBe('#aabbcc');
    expect(hexColourOf(' 12AB34 ')).toBe('#12ab34');
    // The opacity is a colour of an option only.
    expect(hexColourOf('#12ab34cc')).toBeNull();
    expect(hexColourOf('#12AB34CC', true)).toBe('#12ab34cc');
    expect(hexColourOf('#12ab34c', true)).toBeNull();
    expect(hexColourOf('blue', true)).toBeNull();
  });
});
