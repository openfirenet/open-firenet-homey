class OpenFirenetError extends Error {
  constructor(
    code,
    message,
    { status = null, protocolError = null, retryAfterMs = null, cause } = {},
  ) {
    super(message, { cause });
    this.name = 'OpenFirenetError';
    this.code = code;
    this.status = status;
    this.protocolError = protocolError;
    this.retryAfterMs = retryAfterMs;
  }
}

module.exports = { OpenFirenetError };
