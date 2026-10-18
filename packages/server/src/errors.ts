import type { ApiErrorCode, IpcError } from '@ord/core';

/** An error with an API error code whose message is safe to show to the user. */
export class OrdError extends Error {
  readonly code: ApiErrorCode;

  /**
   * @param message shown to the user: must not contain internals such as absolute file system paths
   * @param cause the underlying error, if any; logged, never sent to the renderer
   */
  constructor(code: ApiErrorCode, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'OrdError';
    this.code = code;
  }
}

const INTERNAL_MESSAGE = 'An internal error occurred.';

/**
 * Converts anything thrown by a service into an {@link IpcError}. Only
 * {@link OrdError} messages are passed on; any other error becomes a generic
 * `INTERNAL` error so that paths and stack traces never reach the renderer.
 */
export function toIpcError(error: unknown): IpcError {
  if (error instanceof OrdError) return { code: error.code, message: error.message };
  return { code: 'INTERNAL', message: INTERNAL_MESSAGE };
}
