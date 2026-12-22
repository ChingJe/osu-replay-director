// Settings of this computer: the page edits them and the main process follows them.

/** Their key in the settings of this computer; absent means all on. */
export const EXPORT_NOTICES_SETTING = 'exportNotices';

export interface ExportNotices {
  readonly taskbarProgress: boolean;
  readonly flashWhenFinished: boolean;
  readonly keepAwake: boolean;
}

export const DEFAULT_EXPORT_NOTICES: ExportNotices = Object.freeze({
  taskbarProgress: true,
  flashWhenFinished: true,
  keepAwake: true,
});

export function parseExportNotices(value: unknown): ExportNotices {
  const stored = (typeof value === 'object' ? value : null) as Record<string, unknown> | null;
  return {
    taskbarProgress: stored?.taskbarProgress !== false,
    flashWhenFinished: stored?.flashWhenFinished !== false,
    keepAwake: stored?.keepAwake !== false,
  };
}
