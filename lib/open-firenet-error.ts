interface BridgeErrorDetails extends ErrorOptions {
  status?: number | null;
  protocolError?: string | null;
  retryAfterMs?: number | null;
}

export class OpenFirenetError extends Error {
  readonly code: string;
  readonly status: number | null;
  readonly protocolError: string | null;
  readonly retryAfterMs: number | null;

  constructor(
    code: string,
    message: string,
    {
      status = null,
      protocolError = null,
      retryAfterMs = null,
      cause,
    }: BridgeErrorDetails = {},
  ) {
    super(message, { cause });
    this.name = 'OpenFirenetError';
    this.code = code;
    this.status = status;
    this.protocolError = protocolError;
    this.retryAfterMs = retryAfterMs;
  }
}
