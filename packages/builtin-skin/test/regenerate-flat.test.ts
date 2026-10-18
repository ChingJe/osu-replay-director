import { test } from 'vitest';
import { expectRegeneratedStyle } from './regenerate.ts';

test('regenerating the flat style reproduces the committed files', () => {
  expectRegeneratedStyle('flat');
});
