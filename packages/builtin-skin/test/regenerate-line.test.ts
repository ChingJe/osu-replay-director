import { test } from 'vitest';
import { expectRegeneratedStyle } from './regenerate.ts';

test('regenerating the line style reproduces the committed files', () => {
  expectRegeneratedStyle('line');
});
