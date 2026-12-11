class OpenFirenetError extends Error {
  constructor(
    code,
    message,
    { status = null, protocolError = null, retryAfterMs = null } = {},
  ) {
    super(message);
    this.name = 'OpenFirenetError';
    this.code = code;
    this.status = status;
    this.protocolError = protocolError;
    this.retryAfterMs = retryAfterMs;
  }
}

module.exports = { OpenFirenetError };
