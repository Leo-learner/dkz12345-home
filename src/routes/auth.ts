import { Router } from 'express';
import { sessionFreshEnough, type AuthGate } from '../auth/dkzGate.js';
import { sendOk } from '../errors.js';

export function createAuthRouter(opts: {
  authGate: AuthGate | null;
  authIssuer: string;
  publicBaseUrl: string;
  ownerUserId: string;
  ownerMaxAuthAgeMinutes: number;
}): Router {
  const router = Router();
  const redirectTarget = `${opts.publicBaseUrl}/`;

  const fallbackUrls = {
    signIn: `${opts.authIssuer}/login?redirect_url=${encodeURIComponent(redirectTarget)}`,
    reauth: `${opts.authIssuer}/reauth?redirect_url=${encodeURIComponent(redirectTarget)}`,
    account: `${opts.authIssuer}/account?redirect_url=${encodeURIComponent(redirectTarget)}`,
  };

  router.get('/session', (req, res) => {
    const authUrls = opts.authGate
      ? {
          signIn: opts.authGate.accountUrls.signIn(redirectTarget),
          reauth: opts.authGate.accountUrls.reauth(redirectTarget),
          account: opts.authGate.accountUrls.account(redirectTarget),
        }
      : fallbackUrls;

    if (!opts.authGate) {
      res.set('Cache-Control', 'no-store');
      sendOk(res, {
        authenticated: false,
        isOwner: false,
        needsReauth: false,
        authConfigured: false,
        user: null,
        authUrl: opts.authIssuer,
        authUrls,
      });
      return;
    }

    const result = opts.authGate.authenticate({
      authorization: req.get('authorization'),
      cookie: req.get('cookie'),
    });

    res.set('Cache-Control', 'no-store');
    if (!result.ok) {
      sendOk(res, {
        authenticated: false,
        isOwner: false,
        needsReauth: false,
        authConfigured: true,
        user: null,
        authUrl: opts.authIssuer,
        authUrls,
      });
      return;
    }

    const isOwner = Boolean(opts.ownerUserId && result.user.id === opts.ownerUserId);
    const needsReauth = isOwner && !sessionFreshEnough(result.claims, opts.ownerMaxAuthAgeMinutes);

    sendOk(res, {
      authenticated: true,
      isOwner,
      needsReauth,
      authConfigured: true,
      user: {
        id: result.user.id,
        username: result.user.username,
        name: result.user.name,
        email: result.user.email,
        image: result.user.image,
      },
      authUrl: opts.authIssuer,
      authUrls,
    });
  });

  return router;
}
