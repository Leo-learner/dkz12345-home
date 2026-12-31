import { create } from 'zustand';
import {
  clearAccessToken,
  getAccessToken,
  setAuthUrl,
  silentRefreshToken,
  subscribeAuthExpired,
} from '../api/auth';
import { ApiError } from '../api/client';
import { getAuthSession } from '../api/portal';
import type { AuthUrls, AuthUserView } from '../types/contract';

export type AuthGateStatus =
  | 'loading'
  | 'ready'
  | 'unauthenticated'
  | 'needs_reauth'
  | 'not_owner'
  | 'auth_not_configured'
  | 'error';

export interface SessionExpiredInfo {
  code: string;
  message: string;
  signInUrl?: string;
  reauthUrl?: string;
}

interface AuthState {
  status: AuthGateStatus;
  user: AuthUserView | null;
  authUrl: string;
  authUrls: AuthUrls | null;
  errorMessage: string | null;
  sessionExpired: SessionExpiredInfo | null;
  initialize: () => Promise<void>;
  retryAfterExpiry: () => Promise<boolean>;
  dismissSessionExpired: () => void;
  signOutLocal: () => void;
}

let listenerRegistered = false;

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'loading',
  user: null,
  authUrl: 'https://accounts.dkz12345.com',
  authUrls: null,
  errorMessage: null,
  sessionExpired: null,

  initialize: async () => {
    if (!listenerRegistered) {
      listenerRegistered = true;
      subscribeAuthExpired((info) => {
        const current = get();
        if (current.status === 'ready') {
          set({
            sessionExpired: {
              code: info.code,
              message: info.message,
              signInUrl:
                (typeof info.details?.signInUrl === 'string' ? info.details.signInUrl : undefined) ||
                current.authUrls?.signIn,
              reauthUrl:
                (typeof info.details?.reauthUrl === 'string' ? info.details.reauthUrl : undefined) ||
                current.authUrls?.reauth,
            },
          });
        }
      });
    }

    set({ status: 'loading', errorMessage: null });

    try {
      // 1. Query backend session status first to learn authoritative authUrl & authConfigured
      let session = await getAuthSession();
      setAuthUrl(session.authUrl);

      if (session.authConfigured === false) {
        set({
          status: 'auth_not_configured',
          user: null,
          authUrl: session.authUrl,
          authUrls: session.authUrls,
          sessionExpired: null,
        });
        return;
      }

      // 2. Always attempt silent SSO JWT fetch if we do not yet hold an in-memory Bearer token
      //    (mutations & /api/admin/* strictly require Authorization: Bearer <jwt>).
      if (!getAccessToken()) {
        const token = await silentRefreshToken(session.authUrl);
        if (token) {
          session = await getAuthSession();
        }
      }

      if (!session.authenticated) {
        set({
          status: 'unauthenticated',
          user: null,
          authUrl: session.authUrl,
          authUrls: session.authUrls,
          sessionExpired: null,
        });
        return;
      }

      if (!session.isOwner) {
        set({
          status: 'not_owner',
          user: session.user,
          authUrl: session.authUrl,
          authUrls: session.authUrls,
          sessionExpired: null,
        });
        return;
      }

      if (session.needsReauth) {
        set({
          status: 'needs_reauth',
          user: session.user,
          authUrl: session.authUrl,
          authUrls: session.authUrls,
          sessionExpired: null,
        });
        return;
      }

      set({
        status: 'ready',
        user: session.user,
        authUrl: session.authUrl,
        authUrls: session.authUrls,
        sessionExpired: null,
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'AUTH_NOT_CONFIGURED') {
        set({ status: 'auth_not_configured', errorMessage: err.message });
        return;
      }
      set({
        status: 'error',
        errorMessage: err instanceof Error ? err.message : '无法连接后端服务，请稍后重试',
      });
    }
  },

  retryAfterExpiry: async () => {
    const authUrl = get().authUrl;
    const token = await silentRefreshToken(authUrl);
    if (!token) return false;
    try {
      const session = await getAuthSession();
      if (session.authenticated && session.isOwner && !session.needsReauth) {
        set({
          status: 'ready',
          user: session.user,
          authUrls: session.authUrls,
          sessionExpired: null,
        });
        return true;
      }
    } catch {
      // fall through
    }
    return false;
  },

  dismissSessionExpired: () => set({ sessionExpired: null }),

  signOutLocal: () => {
    clearAccessToken();
    set({
      status: 'unauthenticated',
      user: null,
      sessionExpired: null,
    });
  },
}));
