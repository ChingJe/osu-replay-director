/**
 * A part that a look draws another way takes the values it draws with in the token of that kind,
 * so a look that asks for the kind without them is a type error (`npm run typecheck`), not a
 * failure when the packs are made.
 */
import { describe, expect, it } from 'vitest';
import type {
  CaptionTagTokens,
  GradeTokens,
  JudgementTokens,
  LabelTokens,
  ModTokens,
  TopPlayTokens,
} from '../src/style-packs/builtin/cards/token-types.ts';
import type { BracketChip } from '../src/style-packs/builtin/cards/card-bracket-tokens.ts';
import type { Backing } from '../src/style-packs/builtin/sets/backing-token-types.ts';
import type { HealthPaperFrame } from '../src/style-packs/builtin/sets/health-token-types.ts';

describe('a token kind that draws on paper', () => {
  it('needs the second ink of the set', () => {
    // @ts-expect-error: a paper backing names its second ink.
    const backing: Backing = { kind: 'paper', noun: 'a paper plate', off: 4 };
    // @ts-expect-error: the paper frame of the health names its second ink and its offset.
    const health: HealthPaperFrame = {
      kind: 'paperFrame',
      y: 8,
      height: 18,
      edge: 0,
      inset: { x: 3, y: 3 },
      gap: 120,
    };
    expect([backing.kind, health.kind]).toEqual(['paper', 'paperFrame']);
  });

  it('needs the plates of the best scores', () => {
    // @ts-expect-error: the paper row of the best scores names its second ink, its row and its mods.
    const row: TopPlayTokens = { kind: 'paper', bar: 0 };
    expect(row.kind).toBe('paper');
  });

  it('needs the second ink of the counts and of the chips', () => {
    // @ts-expect-error: the paper tiles of the counts name their second ink and the name's plate.
    const counts: JudgementTokens = { kind: 'paperTile', slant: 0 };
    // @ts-expect-error: the paper chips of the mods name their second ink.
    const chips: ModTokens = { kind: 'paperChip', radiusCap: 0 };
    expect([counts.kind, chips.kind]).toEqual(['paperTile', 'paperChip']);
  });
});

describe('a token kind that draws in brackets', () => {
  it('needs the brackets it draws', () => {
    // @ts-expect-error: the bracket labels name their brackets.
    const label: LabelTokens = { kind: 'bracket', slant: 0, bigShadow: 0 };
    // @ts-expect-error: the reticle grade names its frame, its reticle and its letter.
    const grade: GradeTokens = { kind: 'reticle', ring: 18 };
    // @ts-expect-error: a caption in brackets names them.
    const caption: CaptionTagTokens = { kind: 'bracket' };
    expect([label.kind, grade.kind, caption.kind]).toEqual(['bracket', 'reticle', 'bracket']);
  });

  it('needs the colours of its star chip', () => {
    const shape = { arm: 10, stroke: 2, pad: [6, 16, 6, 16], content: 46, size: 38 } as const;
    // @ts-expect-error: a chip of its own colours names its fill and its ink.
    const own: BracketChip = { ...shape, kind: 'own', mix: 0.55, dark: '#03120f' };
    // @ts-expect-error: a chip of the rating's colour names the dark it mixes it into.
    const mixed: BracketChip = { ...shape, kind: 'mix', fill: '#3f3cb8', ink: '#ffd966' };
    expect([own.kind, mixed.kind]).toEqual(['own', 'mix']);
  });
});
