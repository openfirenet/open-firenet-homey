import { createHash, randomBytes } from 'node:crypto';

const md5 = (input: string) => createHash('md5').update(input).digest('hex');

export class BridgeDigest {
  readonly #password: string;
  #challenge?: { nonce: string; opaque: string };
  #count = 0;
  #clientNonce = randomBytes(16).toString('hex');

  constructor(password: string) {
    this.#password = password;
  }

  get challenged() {
    return Boolean(this.#challenge);
  }

  accept(header: string | null | undefined) {
    const match =
      /^Digest realm="Open Firenet", qop="auth", algorithm=MD5, nonce="([a-f0-9]+)", opaque="([a-f0-9]{32})"(?:, stale=true)?$/.exec(
        header ?? '',
      );
    const [, nonce, opaque] = match ?? [];
    if (nonce?.length !== 48 || opaque === undefined) return false;
    if (nonce !== this.#challenge?.nonce) this.#count = 0;
    this.#challenge = { nonce, opaque };
    return true;
  }

  authorization(method: string, path: string) {
    if (!this.#challenge) return undefined;
    const { nonce, opaque } = this.#challenge;
    const nc = (++this.#count).toString(16).padStart(8, '0');
    const secret = md5(`admin:Open Firenet:${this.#password}`);
    const response = md5(
      `${secret}:${nonce}:${nc}:${this.#clientNonce}:auth:${md5(`${method}:${path}`)}`,
    );
    return `Digest username="admin", realm="Open Firenet", nonce="${nonce}", uri="${path}", algorithm=MD5, response="${response}", opaque="${opaque}", qop=auth, nc=${nc}, cnonce="${this.#clientNonce}"`;
  }
}
