import { describe, expect, it } from 'vitest';
import { firstProblem } from '../src/field-checks.ts';
import {
  checkThumbnailDesign,
  keptThumbnailDesign,
  thumbnailAssetTypes,
} from '../src/thumbnail/check-design.ts';
import { checkThumbnailSource } from '../src/thumbnail/check-source.ts';
import { THUMBNAIL_LIMITS } from '../src/thumbnail/design.ts';
import type { ImageElement, TextElement, ThumbnailDesign } from '../src/thumbnail/design.ts';
import { fitElement, normalRotation } from '../src/thumbnail/ranges.ts';
import {
  applyTemplate,
  isUserElement,
  newElement,
  newElementId,
  resetElement,
} from '../src/thumbnail/edit.ts';
import { THUMBNAIL_TEMPLATES, templateDesign } from '../src/thumbnail/templates.ts';

const check = (value: unknown): string | null =>
  firstProblem(() => checkThumbnailDesign(value, 'thumb'));

function edited(edit: (design: ThumbnailDesign & Record<string, unknown>) => void): unknown {
  const design = templateDesign('bold') as ThumbnailDesign & Record<string, unknown>;
  edit(design);
  return design;
}

function textOf(design: ThumbnailDesign, id: string): TextElement {
  return design.elements.find((element) => element.id === id) as TextElement;
}

describe('the built-in thumbnail templates', () => {
  it('are Bold, Minimal and Stats panel, each a valid design with distinct ids', () => {
    expect(THUMBNAIL_TEMPLATES.map((template) => [template.id, template.name])).toEqual([
      ['bold', 'Bold'],
      ['minimal', 'Minimal'],
      ['stats-panel', 'Stats panel'],
    ]);
    for (const template of THUMBNAIL_TEMPLATES) {
      const design = templateDesign(template.id);
      expect(check(design), template.id).toBeNull();
      expect(design.elements[0]!.type).toBe('bg');
      // New each time: editing one does not change the template.
      design.elements.pop();
      expect(templateDesign(template.id).elements.length).toBe(design.elements.length + 1);
    }
  });

  it('use the condensed and rounded fonts, not Inter', () => {
    for (const template of THUMBNAIL_TEMPLATES) {
      const texts = templateDesign(template.id).elements.filter(
        (element): element is TextElement => element.type === 'text',
      );
      expect(texts.length).toBeGreaterThan(0);
      for (const text of texts) expect(text.style.font, text.id).not.toBe('sans');
    }
  });

  it('fall back to Bold for a template this version does not have', () => {
    expect(templateDesign('from-the-future').templateId).toBe('bold');
  });
});

describe('editing a design', () => {
  it('keeps the user’s own elements and values when another template is applied', () => {
    const design = templateDesign('bold');
    design.fields = { player: { kind: 'manual', value: 'Someone' } };
    const added = newElement('text', newElementId(design), 'My text');
    design.elements.push(added);
    textOf(design, 'title').style.size = 20;
    const applied = applyTemplate(design, 'minimal');
    expect(applied.templateId).toBe('minimal');
    expect(applied.elements.at(-1)).toEqual(added);
    expect(applied.fields).toEqual(design.fields);
    expect(textOf(applied, 'title').style.size).toBe(100);
    expect(check(applied)).toBeNull();
  });

  it('numbers added elements after the highest one', () => {
    const design = templateDesign('bold');
    expect(newElementId(design)).toBe('user-1');
    design.elements.push(newElement('rect', 'user-7', 'Box'));
    expect(newElementId(design)).toBe('user-8');
    expect(isUserElement('user-8')).toBe(true);
    expect(isUserElement('title')).toBe(false);
    for (const type of ['text', 'image', 'rect', 'badge', 'mods'] as const) {
      design.elements.push(newElement(type, newElementId(design), type));
    }
    expect(check(design)).toBeNull();
  });

  it('resets an element to its template, or a user’s to the defaults in its place', () => {
    const design = templateDesign('stats-panel');
    const title = textOf(design, 'title');
    expect(resetElement(design, { ...title, x: 0, text: 'x' })).toEqual(title);
    const picture: ImageElement = {
      ...(newElement('image', 'user-1', 'Logo') as ImageElement),
      x: 5,
      border: 9,
      source: { sha256: 'a'.repeat(64), type: 'png', name: 'logo.png' },
    };
    const reset = resetElement(design, picture) as ImageElement;
    expect(reset.x).toBe(5);
    expect(reset.border).toBe(0);
    expect(reset.source).toEqual(picture.source);
    // A template element its template does not have cannot be reset.
    expect(resetElement({ ...design, templateId: 'bold' }, textOf(design, 'l1'))).toBeNull();
  });
});

describe('checkThumbnailDesign', () => {
  it('accepts designs with manual values and pictures of the asset folder', () => {
    const design = templateDesign('minimal');
    design.fields = { pp: { kind: 'manual', value: '727' }, acc: { kind: 'source' } };
    (design.elements[1] as ImageElement).source = {
      sha256: 'c'.repeat(64),
      type: 'jpeg',
      name: 'me.jpg',
    };
    expect(check(design)).toBeNull();
    expect(thumbnailAssetTypes(design)).toEqual(new Map([['c'.repeat(64), ['jpeg']]]));
  });

  it('refuses anything else, by the path of the first wrong field', () => {
    const cases: [string, unknown][] = [
      ['thumb must be an object', null],
      ['thumb must be an object with the fields', edited((d) => (d.extra = 1))],
      ['thumb.templateId must be a template id', edited((d) => (d.templateId = '../x'))],
      [
        'thumb.elements must be a list of at most 100',
        edited((d) => {
          for (let i = 0; i < 100; i++) d.elements.push(newElement('rect', `user-${i}`, 'Box'));
        }),
      ],
      [
        'thumb.elements[1].id must be an id no other element has',
        edited((d) => (d.elements[1]!.id = 'bg')),
      ],
      ['thumb.elements[1].id must be an id of', edited((d) => (d.elements[1]!.id = 'Bad Id'))],
      [
        'thumb.elements[2].type must be bg only first',
        edited((d) => d.elements.splice(2, 0, { ...d.elements[0]!, id: 'bg-2' })),
      ],
      [
        'thumb.elements[1].type must be one of',
        edited((d) => Object.assign(d.elements[1]!, { type: 'video' })),
      ],
      [
        'thumb.elements[1] must be an object with the fields',
        edited((d) => Object.assign(d.elements[1]!, { onclick: 'x' })),
      ],
      ['thumb.elements[1].x must be a number', edited((d) => (d.elements[1]!.x = Number.NaN))],
      ['thumb.elements[1].w must be a number', edited((d) => (d.elements[1]!.w = Infinity))],
      ['thumb.elements[1].h must be a number from 0', edited((d) => (d.elements[1]!.h = -1))],
      [
        'thumb.elements[1].name must be a text of 1 to 80',
        edited((d) => (d.elements[1]!.name = 'x'.repeat(81))),
      ],
      [
        'thumb.elements[1].hidden must be true or false',
        edited((d) => Object.assign(d.elements[1]!, { hidden: 0 })),
      ],
      [
        'thumb.elements[0].dim must be a number from 0 to 1',
        edited((d) => Object.assign(d.elements[0]!, { dim: 1.5 })),
      ],
      [
        'thumb.elements[3].text must be a text of 0 to 2000',
        edited((d) => ((d.elements[3] as TextElement).text = 'x'.repeat(2001))),
      ],
      [
        'thumb.elements[3].style.fill.colour must be accent or a colour',
        edited(
          (d) => ((d.elements[3] as TextElement).style.fill = { kind: 'solid', colour: '#FFFFFF' }),
        ),
      ],
      [
        'thumb.elements[3].style.glowColour must be accent or a colour',
        edited((d) => Object.assign((d.elements[3] as TextElement).style, { glowColour: 'red' })),
      ],
      [
        'thumb.elements[3].style.fill.kind must be one of solid, gradient',
        edited((d) =>
          Object.assign((d.elements[3] as TextElement).style, {
            fill: { kind: 'image', colour: '#ffffff' },
          }),
        ),
      ],
      [
        'thumb.elements[3].style.font must be one of sans, condensed, rounded',
        edited((d) => Object.assign((d.elements[3] as TextElement).style, { font: 'Comic Sans' })),
      ],
      [
        'thumb.elements[3].style.weight must be one of',
        edited((d) => Object.assign((d.elements[3] as TextElement).style, { weight: 1000 })),
      ],
      [
        'thumb.elements[3].style.size must be a number from 4 to 400',
        edited((d) => ((d.elements[3] as TextElement).style.size = 1e9)),
      ],
      [
        'thumb.elements[6].source must be an object',
        edited((d) => Object.assign(d.elements[6]!, { source: 'https://example.com/a.png' })),
      ],
      [
        'thumb.elements[6].source.sha256 must be a SHA-256',
        edited((d) =>
          Object.assign(d.elements[6]!, { source: { sha256: '../x', type: 'png', name: 'a' } }),
        ),
      ],
      [
        'thumb.elements[6].source.type must be one of png, jpeg, webp',
        edited((d) =>
          Object.assign(d.elements[6]!, {
            source: { sha256: 'a'.repeat(64), type: 'gif', name: 'a' },
          }),
        ),
      ],
      [
        'thumb.fields must be keyed by thumbnail tokens',
        edited((d) => Object.assign(d.fields, { nope: { kind: 'source' } })),
      ],
      [
        'thumb.fields.player.value must be a text of 0 to 500',
        edited((d) => (d.fields.player = { kind: 'manual', value: 'x'.repeat(501) })),
      ],
      [
        'thumb.fields.player.kind must be one of source, manual',
        edited((d) => Object.assign(d.fields, { player: { kind: 'api' } })),
      ],
      [
        'thumb.fields.player must be an object with the fields kind',
        edited((d) => Object.assign(d.fields, { player: { kind: 'source', value: 'x' } })),
      ],
    ];
    for (const [message, value] of cases) expect(check(value), message).toContain(message);
  });

  it('refuses a key named after the prototype, and class instances', () => {
    const json = JSON.stringify(templateDesign('bold')).replace(
      '"fields":{}',
      '"fields":{"__proto__":{"kind":"source"}}',
    );
    expect(check(JSON.parse(json))).toContain('thumb.fields must be keyed by thumbnail tokens');
    expect(check(Object.assign(new (class {})(), templateDesign('bold')))).toBe(
      'thumb must be an object',
    );
  });
});

describe('checkThumbnailSource', () => {
  const source = (value: unknown) => firstProblem(() => checkThumbnailSource(value, 'source'));

  it('accepts the project, a replay or a beatmap of the library', () => {
    expect(source({ kind: 'project' })).toBeNull();
    expect(source({ kind: 'replay', replayId: 'imported:0123456789abcdef' })).toBeNull();
    expect(
      source({ kind: 'beatmap', beatmap: { setId: 'stable:12', md5: 'a'.repeat(32) } }),
    ).toBeNull();
  });

  it('refuses anything else', () => {
    expect(source({ kind: 'url' })).toContain(
      'source.kind must be one of project, replay, beatmap',
    );
    expect(source({ kind: 'replay', replayId: '/etc/passwd' })).toContain('a library id');
    expect(source({ kind: 'beatmap', beatmap: { setId: 'stable:12', md5: 'x' } })).toContain('MD5');
    expect(source({ kind: 'project', path: '/x' })).toContain('must be an object with the fields');
  });
});

describe('keeping a design within its limits', () => {
  it('fits whatever an edit makes into what the check takes', () => {
    const design = templateDesign('bold');
    const text = textOf(design, 'title');
    const wild: TextElement = {
      ...text,
      x: 5000,
      y: -9999,
      w: -5,
      h: Number.NaN,
      rotation: 720 + 90,
      name: 'n'.repeat(200),
      text: 't'.repeat(3000),
      style: { ...text.style, size: 1000, tracking: -50, shadowAlpha: 2 },
    };
    expect(check({ ...design, elements: [design.elements[0], wild] })).not.toBeNull();
    const fitted = fitElement(wild);
    expect(fitted).toMatchObject({ x: 4096, y: -4096, w: 0, h: 0, rotation: 90 });
    expect(fitted.style).toMatchObject({ size: 400, tracking: -20, shadowAlpha: 1 });
    expect(fitted.text).toHaveLength(2000);
    expect(check({ ...design, elements: [design.elements[0], fitted] })).toBeNull();
    expect(normalRotation(-190)).toBe(170);
    expect(normalRotation(180)).toBe(-180);
    expect(normalRotation(45)).toBe(45);
  });

  it('leaves out the user’s topmost elements that a template leaves no room for', () => {
    const design = templateDesign('bold');
    for (let index = 1; index <= THUMBNAIL_LIMITS.elements; index++) {
      design.elements.push(newElement('rect', `user-${index}`, `Box ${index}`));
    }
    const applied = applyTemplate(design, 'stats-panel');
    expect(applied.elements).toHaveLength(THUMBNAIL_LIMITS.elements);
    expect(applied.elements.at(-1)?.id).toBe(
      `user-${THUMBNAIL_LIMITS.elements - templateDesign('stats-panel').elements.length}`,
    );
    expect(check(applied)).toBeNull();
  });
});

describe('a design kept that does not pass', () => {
  it('keeps the elements and fields that do', () => {
    const design = templateDesign('bold');
    const broken = {
      templateId: 'bold',
      elements: [
        ...design.elements,
        { ...design.elements[1], id: 'title', name: 'twice' },
        { ...design.elements[2], id: 'user-1', rotation: 9999 },
        { ...design.elements[0], id: 'bg-2' },
        'junk',
      ],
      fields: { player: { kind: 'manual', value: 'Me' }, nope: { kind: 'source' } },
    };
    expect(check(broken)).not.toBeNull();
    const kept = keptThumbnailDesign(broken);
    expect(kept?.dropped).toBe(5);
    expect(kept?.design.elements).toEqual(design.elements);
    expect(kept?.design.fields).toEqual({ player: { kind: 'manual', value: 'Me' } });
    expect(check(kept?.design)).toBeNull();
    expect(keptThumbnailDesign({ templateId: '!', elements: [], fields: 3 })?.design).toEqual({
      templateId: 'bold',
      elements: [],
      fields: {},
    });
    expect(keptThumbnailDesign('nothing')).toBeNull();
    expect(keptThumbnailDesign({ elements: 'no' })).toBeNull();
  });
});
