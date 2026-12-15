/** Text for the model. Never carries a stack, a response body or a secret. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

export type ApiErrorKind = 'offline' | 'network' | 'http' | 'bad_response';

export interface ApiErrorInit {
  kind: ApiErrorKind;
  status?: number;
  code?: string;
}

/**
 * Failure of one API call. `kind` tells callers whether a POST may have reached
 * the server: `offline` never did; `network` and `bad_response` may have.
 */
export class ApiError extends ToolError {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly code?: string;

  constructor(message: string, init: ApiErrorInit) {
    super(message);
    this.name = 'ApiError';
    this.kind = init.kind;
    if (init.status !== undefined) this.status = init.status;
    if (init.code !== undefined) this.code = init.code;
  }
}
