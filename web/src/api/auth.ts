const DEFAULT_AUTH_URL = 'https://accounts.dkz12345.com';

let accessToken: string | null = null;
let tokenExpiresAtMs = 0;
let activeAuthUrl: string =
  (import.meta.env.VITE_DKZ_AUTH_URL as string | undefined)?.replace(/\/+$/, '') || DEFAULT_AUTH_URL;
let refreshTimer: number | null = null;
let inFlightRefresh: Promise<string | null> | null = null;

type AuthExpiredListener = (info: { code: string; message: string; details?: Record<string, unknown> }) => void;
const authExpiredListeners = new Set<AuthExpiredListener>();

export function subscribeAuthExpired(listener: AuthExpiredListener): () => void {
  authExpiredListeners.add(listener);
  return () => authExpiredListeners.delete(listener);
}

export function notifyAuthExpired(info: { code: string; message: string; details?: Record<string, unknown> }): void {
  for (const listener of authExpiredListeners) {
    listener(info);
  }
}

export function getAuthUrl(): string {
  return activeAuthUrl;
}

export function setAuthUrl(url: string | null | undefined): void {
  if (url && typeof url === 'string' && url.trim()) {
    activeAuthUrl = url.trim().replace(/\/+$/, '');
  }
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function clearAccessToken(): void {
  accessToken = null;
  tokenExpiresAtMs = 0;
  if (refreshTimer !== null) {
    window.clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

function parseJwtExpMs(token: string): number {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return 0;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = atob(padded);
    const payload = JSON.parse(json) as { exp?: unknown };
    if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
    return 0;
  } catch {
    return 0;
  }
}

function scheduleAutoRefresh(): void {
  if (refreshTimer !== null) {
    window.clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  if (!accessToken || !tokenExpiresAtMs) return;

  // Refresh 60 seconds before expiry (minimum 10 seconds delay to avoid tight loops)
  const delayMs = Math.max(10_000, tokenExpiresAtMs - Date.now() - 60_000);
  refreshTimer = window.setTimeout(() => {
    void silentRefreshToken();
  }, delayMs);
}

export function setAccessToken(token: string | null, explicitExpiresAt?: string | number): void {
  if (!token) {
    clearAccessToken();
    return;
  }
  accessToken = token;
  let expMs = parseJwtExpMs(token);
  if (!expMs && explicitExpiresAt) {
    expMs = typeof explicitExpiresAt === 'number' ? explicitExpiresAt * 1000 : Date.parse(explicitExpiresAt);
  }
  tokenExpiresAtMs = Number.isFinite(expMs) ? expMs : 0;
  scheduleAutoRefresh();
}

/**
 * Silently fetch a short-lived RS256 JWT from dkz-auth (/api/token) using SSO cookies.
 * Uses a single-flight promise so concurrent callers share one refresh request.
 * Token is strictly kept in memory (never written to localStorage/sessionStorage).
 */
export async function silentRefreshToken(authUrlOverride?: string): Promise<string | null> {
  if (authUrlOverride) {
    setAuthUrl(authUrlOverride);
  }
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async () => {
    try {
      const target = `${activeAuthUrl}/api/token`;
      const res = await fetch(target, {
        method: 'GET',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        clearAccessToken();
        return null;
      }
      const data = (await res.json()) as {
        token?: string;
        jwt?: string;
        expiresAt?: string | number;
        data?: { token?: string; expiresAt?: string | number };
      };
      const token = data.token || data.jwt || data.data?.token || null;
      const expiresAt = data.expiresAt ?? data.data?.expiresAt;
      if (!token || typeof token !== 'string') {
        clearAccessToken();
        return null;
      }
      setAccessToken(token, expiresAt);
      return token;
    } catch {
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}
