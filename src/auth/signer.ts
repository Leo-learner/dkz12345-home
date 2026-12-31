import crypto from 'node:crypto';

export interface OwnerJwtSigner {
  mint(azpOrigin: string, ttlSeconds?: number): string;
}

const b64url = (input: Buffer | string): string => Buffer.from(input).toString('base64url');

/**
 * Mints ephemeral 60-second RS256 owner JWTs accepted by ClawDrop's dkz-gate.
 */
export function createOwnerJwtSigner(opts: {
  privateKeyPem: string;
  publicKeyPem: string;
  issuer: string;
  ownerUserId: string;
  ownerUsername?: string;
}): OwnerJwtSigner | null {
  if (!opts.privateKeyPem || !opts.publicKeyPem || !opts.ownerUserId) return null;
  const privateKey = crypto.createPrivateKey(opts.privateKeyPem);
  const kid = 'dkz_' + crypto.createHash('sha256').update(opts.publicKeyPem).digest('hex').slice(0, 12);
  const issuer = opts.issuer.replace(/\/+$/, '');
  const username = opts.ownerUsername || 'Leo';

  return {
    mint(azpOrigin: string, ttlSeconds = 60): string {
      const now = Math.floor(Date.now() / 1000);
      const header = { alg: 'RS256', typ: 'JWT', kid };
      const payload = {
        iss: issuer,
        sub: opts.ownerUserId,
        sid: `dkz_home_${crypto.randomUUID()}`,
        azp: azpOrigin.replace(/\/+$/, ''),
        iat: now,
        nbf: now - 5,
        exp: now + ttlSeconds,
        auth_time: now,
        username,
        role: 'admin',
      };
      const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
      const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), privateKey);
      return `${signingInput}.${b64url(sig)}`;
    },
  };
}
