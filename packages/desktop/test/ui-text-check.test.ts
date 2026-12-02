import { describe, expect, it } from 'vitest';
import {
  applyAllowlist,
  linesOf,
  sharedWording,
  stringsOf,
} from '../../../scripts/check-ui-text.mjs';

const phrases = (source: string) => sharedWording(stringsOf(source)).map((hit) => hit.phrase);

describe('the check for wording that says a setting is shared', () => {
  it('finds each phrase in a string and a template string, in any case', () => {
    expect(phrases(`const a = 'Shared by every leaderboard';`)).toEqual([
      'Shared by',
      'every leaderboard',
    ]);
    const interpolation = ['$', '{x}'].join('');
    expect(phrases(`const a = \`All Clips follow ${interpolation}\`;`)).toEqual(['All Clips']);
    expect(phrases(`tip("PROJECT-WIDE")`)).toEqual(['PROJECT-WIDE']);
    expect(phrases(`const a = "it follows the first one";`)).toEqual(['follows the first']);
    expect(phrases(`const a = "all follow it";`)).toEqual(['all follow']);
    expect(phrases(`const a = "for every card";`)).toEqual(['for every card']);
  });

  it('reads no comment and no code, only the text between quotes', () => {
    expect(phrases(`// shared by every clip\nconst every_clip = 1;`)).toEqual([]);
    expect(phrases(`/* all clips */ const a = 'fine';`)).toEqual([]);
    expect(phrases(`const a = 'a' + every_clip;`)).toEqual([]);
  });

  it('gives the line of a string that spans lines', () => {
    const hits = sharedWording(stringsOf('const a = 1;\nconst b = `x\nevery clip`;\n'));
    expect(hits.map((hit) => hit.line)).toEqual([2]);
  });

  it('reads a template nested in the expression of another, and every match of a string', () => {
    const nested = ['const a = `x ', '$', "{c ? `shared by every clip` : ''} y`;"].join('');
    expect(phrases(nested)).toEqual(['shared by', 'every clip']);
    expect(phrases(`const a = 'every clip and all clips';`)).toEqual(['every clip', 'all clips']);
    // A quote inside a regular expression opens no string.
    expect(phrases(`const r = /'/; const a = 'every clip';`)).toEqual(['every clip']);
  });

  it('reads a Markdown page line by line', () => {
    const hits = sharedWording(linesOf('fine\nThe mods are shared with all clips.\nfine'));
    expect(hits.map((hit) => [hit.line, hit.phrase])).toEqual([
      [2, 'shared with'],
      [2, 'all clips'],
    ]);
  });

  it('lets an allowlist entry cover the hits inside its words, and reports an entry that covers none', () => {
    const hits = sharedWording(stringsOf(`x('Select every clip on the unlocked tracks')`));
    const entry = { file: 'f.ts', text: 'Select every clip', reason: 'r' };
    const unused = { file: 'f.ts', text: 'all clips', reason: 'r' };
    const { open, stale } = applyAllowlist(hits, [entry, unused]);
    expect(open).toEqual([]);
    expect(stale.map((one) => one.entry)).toEqual([unused]);
    // An allowed first occurrence does not hide a second one, unless the entry allows two.
    const twice = sharedWording(stringsOf(`x('every clip'); y('every clip')`));
    const once = { file: 'f.ts', text: 'every clip', reason: 'r' };
    expect(applyAllowlist(twice, [once]).open).toHaveLength(1);
    expect(applyAllowlist(twice, [{ ...once, count: 2 }]).open).toEqual([]);
    expect(applyAllowlist(twice.slice(0, 1), [{ ...once, count: 2 }]).stale).toHaveLength(1);
    // Words that do not contain the phrase do not cover it.
    expect(applyAllowlist(hits, [{ file: 'f.ts', text: 'Select', reason: 'r' }]).open).toHaveLength(
      1,
    );
  });
});
