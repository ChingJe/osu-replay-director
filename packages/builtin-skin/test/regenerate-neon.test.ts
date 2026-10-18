import { test } from 'vitest';
import { expectRegeneratedStyle } from './regenerate.ts';

test('regenerating the neon style reproduces the committed files', () => {
  expectRegeneratedStyle('neon');
});
