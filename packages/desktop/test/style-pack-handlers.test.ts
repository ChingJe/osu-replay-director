import type { StylePackService } from '@ord/server';
import { describe, expect, it, vi } from 'vitest';
import {
  STYLE_PACK_OPEN_DIALOG,
  createStylePackHandlers,
} from '../src/handlers/style-pack-handlers.ts';

describe('style pack handlers', () => {
  it('pick a file in a dialog that remembers its own folder, naming it by a token', async () => {
    const showOpenDialog = vi.fn(async (..._args: unknown[]) => [] as string[]);
    const handlers = createStylePackHandlers({
      stylePacks: {} as StylePackService,
      showOpenDialog,
    });
    expect(await handlers['stylePacks.pickFile']({})).toBeNull();
    expect(showOpenDialog).toHaveBeenCalledWith(STYLE_PACK_OPEN_DIALOG, 'import-style-pack');
    showOpenDialog.mockResolvedValueOnce(['/packs/one.ordstyle']);
    const offered = await handlers['stylePacks.pickFile']({});
    expect(offered).toMatch(/^[0-9a-f]{32}$/);
  });
});
