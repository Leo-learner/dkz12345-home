import crypto, { createPublicKey, verify as cryptoVerify, type KeyObject } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors.js';
import type { AuthSessionClaims, AuthUser } from '../types.js';

export const AUTH_ISSUER = 'https://accounts.dkz12345.com';
export const SESSION_COOKIE = '__dkz_session';

export type TokenSource = 'bearer' | 'cookie';

export type AuthResult =
  | { ok: true; user: AuthUser; claims: AuthSessionClaims; source: TokenSource }
  | { ok: false; reason: 'missing' | 'invalid' };

export type OwnerGateResult =
  | { ok: true; user: AuthUser; claims: AuthSessionClaims; source: TokenSource }
  | { ok: false; status: 401; reason: 'unauthenticated' }
  | { ok: false; status: 403; reason: 'not-owner' | 'stale-session'; user: AuthUser };

export interface HeadersLike {
  authorization?: string | string[] | undefined;
  cookie?: string | string[] | undefined;
}

export interface AuthGateOptions {
  jwtKey: string;
  siteOrigin: string;
  issuer?: string;
  accountsUrl?: string;
  clockToleranceSec?: number;
  maxAuthAgeMinutes?: number;
}

export interface AuthGate {
  verify(token: string): AuthSessionClaims | null;
  authenticate(headers: HeadersLike): AuthResult;
  requireOwner(
    headers: HeadersLike,
    options: { ownerUserId: string; bearerOnly?: boolean; maxAuthAgeMinutes?: number },
  ): OwnerGateResult;
  accountUrls: {
    signIn(redirectUrl: string): string;
    reauth(redirectUrl: string): string;
    account(redirectUrl?: string): string;
  };
}

function normalizePem(pem: string): string {
  return pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem;
}

function headerString(val: string | string[] | undefined): string {
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'string') return val[0];
  return '';
}

function parseBearer(headers: HeadersLike): string | null {
  const auth = headerString(headers.authorization).trim();
  if (!auth.toLowerCase().startsWith('bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

function parseCookie(headers: HeadersLike, name: string): string | null {
  const raw = headerString(headers.cookie);
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      const value = part.slice(idx + 1).trim();
      if (!value) return null;
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function toAuthUser(claims: AuthSessionClaims): AuthUser {
  return {
    id: claims.sub,
    sessionId: claims.sid,
    username: claims.username,
    name: typeof claims.name === 'string' && claims.name.trim() ? claims.name.trim() : null,
    email: typeof claims.email === 'string' && claims.email.trim() ? claims.email.trim() : null,
    image: typeof claims.image === 'string' && claims.image.trim() ? claims.image.trim() : null,
    authTime: claims.auth_time,
  };
}

export function sessionFreshEnough(
  claims: AuthSessionClaims,
  maxAuthAgeMinutes: number,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!Number.isFinite(maxAuthAgeMinutes) || maxAuthAgeMinutes <= 0) return false;
  const authTime = claims.auth_time;
  if (typeof authTime !== 'number' || !Number.isSafeInteger(authTime) || authTime <= 0) {
    return false;
  }
  const ageSeconds = nowSeconds - authTime;
  return ageSeconds >= -60 && ageSeconds < maxAuthAgeMinutes * 60;
}

export function createAuthGate(options: AuthGateOptions): AuthGate {
  const issuer = (options.issuer ?? AUTH_ISSUER).replace(/\/+$/, '');
  const accountsUrl = (options.accountsUrl ?? issuer).replace(/\/+$/, '');
  const siteOrigin = options.siteOrigin.replace(/\/+$/, '');
  const clockTolerance = options.clockToleranceSec ?? 10;
  const defaultMaxAuthAgeMinutes = options.maxAuthAgeMinutes ?? 12 * 60;

  let publicKey: KeyObject;
  try {
    publicKey = createPublicKey(normalizePem(options.jwtKey));
  } catch (err) {
    throw new Error(`Invalid jwtKey PEM: ${err instanceof Error ? err.message : String(err)}`);
  }

  function verify(token: string): AuthSessionClaims | null {
    if (typeof token !== 'string' || token.length === 0) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headB64, payloadB64, sigB64] = parts;
    if (!headB64 || !payloadB64 || !sigB64) return null;

    const header = decodeBase64UrlJson(headB64);
    if (!header || header.alg !== 'RS256') return null;

    let sigBuf: Buffer;
    try {
      sigBuf = Buffer.from(sigB64, 'base64url');
    } catch {
      return null;
    }
    const signingInput = Buffer.from(`${headB64}.${payloadB64}`, 'utf8');
    const sigOk = cryptoVerify('RSA-SHA256', signingInput, publicKey, sigBuf);
    if (!sigOk) return null;

    const payload = decodeBase64UrlJson(payloadB64);
    if (!payload) return null;

    const now = Math.floor(Date.now() / 1000);
    if (payload.iss !== issuer) return null;
    if (payload.azp !== siteOrigin) return null;
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) return null;
    if (typeof payload.sid !== 'string' || payload.sid.length === 0) return null;
    if (typeof payload.username !== 'string' || payload.username.length === 0) return null;
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return null;
    if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf)) return null;
    if (typeof payload.auth_time !== 'number' || !Number.isSafeInteger(payload.auth_time)) return null;
    if (now > payload.exp + clockTolerance) return null;
    if (now < payload.nbf - clockTolerance) return null;

    return payload as AuthSessionClaims;
  }

  function authenticate(headers: HeadersLike): AuthResult {
    const bearer = parseBearer(headers);
    if (bearer) {
      const claims = verify(bearer);
      if (!claims) return { ok: false, reason: 'invalid' };
      return { ok: true, user: toAuthUser(claims), claims, source: 'bearer' };
    }
    const cookie = parseCookie(headers, SESSION_COOKIE);
    if (cookie) {
      const claims = verify(cookie);
      if (!claims) return { ok: false, reason: 'invalid' };
      return { ok: true, user: toAuthUser(claims), claims, source: 'cookie' };
    }
    return { ok: false, reason: 'missing' };
  }

  function requireOwner(
    headers: HeadersLike,
    opts: { ownerUserId: string; bearerOnly?: boolean; maxAuthAgeMinutes?: number },
  ): OwnerGateResult {
    const result = authenticate(headers);
    if (!result.ok) {
      return { ok: false, status: 401, reason: 'unauthenticated' };
    }
    if (opts.bearerOnly && result.source !== 'bearer') {
      return { ok: false, status: 401, reason: 'unauthenticated' };
    }
    if (!opts.ownerUserId || result.user.id !== opts.ownerUserId) {
      return { ok: false, status: 403, reason: 'not-owner', user: result.user };
    }
    const maxAge = opts.maxAuthAgeMinutes ?? defaultMaxAuthAgeMinutes;
    if (!sessionFreshEnough(result.claims, maxAge)) {
      return { ok: false, status: 403, reason: 'stale-session', user: result.user };
    }
    return result;
  }

  return {
    verify,
    authenticate,
    requireOwner,
    accountUrls: {
      signIn: (redirectUrl) => `${accountsUrl}/login?redirect_url=${encodeURIComponent(redirectUrl)}`,
      reauth: (redirectUrl) => `${accountsUrl}/reauth?redirect_url=${encodeURIComponent(redirectUrl)}`,
      account: (redirectUrl) =>
        redirectUrl
          ? `${accountsUrl}/account?redirect_url=${encodeURIComponent(redirectUrl)}`
          : `${accountsUrl}/account`,
    },
  };
}

// ---- Short-lived HMAC download ticket for browser <a> / window.open downloads ----

export interface DownloadTicketPayload {
  kind: 'clawdrop' | 'staged';
  fileId: string;
  userId: string;
  exp: number;
}

export class DownloadTicketSigner {
  private readonly secret: string;

  constructor(secret: string) {
    this.secret = secret;
  }

  mint(kind: 'clawdrop' | 'staged', fileId: string, userId: string, ttlSeconds = 600): string {
    const payload: DownloadTicketPayload = {
      kind,
      fileId,
      userId,
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', this.secret).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  }

  verify(ticket: string, expectedKind: 'clawdrop' | 'staged', expectedFileId: string): DownloadTicketPayload | null {
    const parts = ticket.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    if (!encoded || !sig) return null;

    const expectedSig = crypto.createHmac('sha256', this.secret).update(encoded).digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const parsed = decodeBase64UrlJson(encoded);
    if (!parsed) return null;
    if (parsed.kind !== expectedKind || parsed.fileId !== expectedFileId) return null;
    if (typeof parsed.userId !== 'string' || !parsed.userId) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) return null;

    return parsed as unknown as DownloadTicketPayload;
  }
}

// ---- Express Middleware Factory ----

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

export function createOwnerMiddleware(opts: {
  authGate: AuthGate | null;
  ownerUserId: string;
  publicBaseUrl: string;
  bearerOnly?: boolean;
}) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!opts.authGate || !opts.ownerUserId) {
      next(new AppError(503, 'AUTH_NOT_CONFIGURED', '服务端尚未配置 dkz-auth SSO 公钥或 OWNER_USER_ID'));
      return;
    }

    const result = opts.authGate.requireOwner(
      {
        authorization: req.get('authorization'),
        cookie: req.get('cookie'),
      },
      {
        ownerUserId: opts.ownerUserId,
        bearerOnly: opts.bearerOnly,
      },
    );

    if (result.ok) {
      req.authUser = result.user;
      next();
      return;
    }

    if (result.status === 401) {
      next(
        new AppError(401, 'UNAUTHORIZED', '请先登录 dkz12345 账号', {
          signInUrl: opts.authGate.accountUrls.signIn(`${opts.publicBaseUrl}/`),
        }),
      );
      return;
    }

    if (result.reason === 'not-owner') {
      next(new AppError(403, 'NOT_OWNER', '仅限主人账号访问'));
      return;
    }

    next(
      new AppError(403, 'REAUTH_REQUIRED', '登录态已超过验证时效，请重新验证密码', {
        reauthUrl: opts.authGate.accountUrls.reauth(`${opts.publicBaseUrl}/`),
      }),
    );
  };
}
