import { describe, expect, it } from 'vitest';
import { STYLE_ID } from '../src/index.ts';
import {
  DRAFT_HASH_DIGITS,
  draftHashOf,
  draftHashesIn,
  draftStyleId,
  isDraftStyleId,
} from '../src/style-packs/draft-id.ts';

const HASH = '3fa9c0d27b41e8a5c0ffee00112233445566778899aabbccddeeff0011223344';

describe('draft ids', () => {
  it('carry the first 16 digits of the hash and the pack id without its namespace', () => {
    const id = draftStyleId(HASH, 'mine:combo.glow');
    expect(id).toBe('draft-3fa9c0d27b41e8a5:combo.glow');
    expect(STYLE_ID.test(id)).toBe(true);
    expect(DRAFT_HASH_DIGITS).toBe(16);
  });

  it('are told from every other id', () => {
    expect(isDraftStyleId('draft-3fa9c0d27b41e8a5:combo.glow')).toBe(true);
    expect(isDraftStyleId('mine:combo.glow')).toBe(false);
    expect(isDraftStyleId('builtin:combo.arc')).toBe(false);
    // One digit short, one digit too many, upper case.
    expect(isDraftStyleId('draft-3fa9c0d27b41e8a:combo.glow')).toBe(false);
    expect(isDraftStyleId('draft-3fa9c0d27b41e8a5f:combo.glow')).toBe(false);
    expect(isDraftStyleId('draft-3FA9C0D27B41E8A5:combo.glow')).toBe(false);
  });

  it('give back the hash they were made with', () => {
    expect(draftHashOf(draftStyleId(HASH, 'mine:pp.plain'))).toBe('3fa9c0d27b41e8a5');
    expect(draftHashOf('mine:pp.plain')).toBeNull();
  });

  it('differ when the hash differs and agree when it does not', () => {
    const other = `${'0'.repeat(16)}${HASH.slice(16)}`;
    expect(draftStyleId(HASH, 'mine:combo.glow')).not.toBe(draftStyleId(other, 'mine:combo.glow'));
    expect(draftStyleId(HASH, 'mine:combo.glow')).toBe(draftStyleId(HASH, 'mine:combo.glow'));
  });

  it('refuse what cannot be an id', () => {
    expect(() => draftStyleId('xyz', 'mine:combo.glow')).toThrow();
    expect(() => draftStyleId(HASH, 'no-colon')).toThrow();
    expect(() => draftStyleId(HASH, 'mine:NotAType')).toThrow();
  });

  it('are found in any text that names them', () => {
    const text = JSON.stringify({
      a: { styleId: 'draft-3fa9c0d27b41e8a5:combo.glow' },
      b: ['draft-0123456789abcdef:pp.plain', 'builtin:combo.arc', 'draft-short:x.y'],
    });
    expect(draftHashesIn(text).sort()).toEqual(['0123456789abcdef', '3fa9c0d27b41e8a5']);
    expect(draftHashesIn('nothing here')).toEqual([]);
  });
});
