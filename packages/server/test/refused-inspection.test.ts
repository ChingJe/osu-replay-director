import { describe, expect, it } from 'vitest';
import { refusedInspection } from '../src/media/refused-inspection.ts';

describe('the inspection of a file that was not looked at', () => {
  it('names the file by what follows the last separator of either platform, and refuses it', () => {
    for (const file of ['/media/clips/a.mov', 'D:\\clips\\a.mov', '\\\\nas\\share\\a.mov']) {
      const found = refusedInspection(file, { quality: 'high' }, 'Not here.');
      expect(found).toMatchObject({
        token: '',
        name: 'a.mov',
        displayPath: file,
        outcome: 'refused',
        refusal: 'Not here.',
        kind: 'other',
        linkable: false,
        facts: [],
        sounds: [],
        defaults: { quality: 'high' },
      });
    }
  });
});
