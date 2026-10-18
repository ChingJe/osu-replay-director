import { test } from 'vitest';
import { expectRegeneratedStyle } from './regenerate.ts';

test('regenerating the clean style reproduces the committed files', () => {
  expectRegeneratedStyle('clean');
});
