import { Router, Request, Response, NextFunction } from 'express';
import passport from 'passport';
import { authRateLimit, loginRateLimit } from '../middleware/rateLimit';
import { verifyAccessTokenMiddleware } from '../middleware/auth';
import { uploadAvatar } from '../middleware/upload';
import { requireFile } from '../middleware/requireFile';
import { sanitizeReturnPath } from '../utils/return-path';
import { oauthLoginErrorCode } from '../utils/oauth-errors';
import * as authController from '../controllers/auth.controller';

const router = Router();

router.post('/login', loginRateLimit, authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);
// Signs out every other device of the user, keeping this one signed in.
router.post('/logout-others', verifyAccessTokenMiddleware, authController.logoutOtherDevices);
router.post('/forgot-password', authRateLimit, authController.forgotPassword);
router.post('/reset-password', authRateLimit, authController.resetPasswordWithToken);
router.post('/change-password', verifyAccessTokenMiddleware, authController.changePassword);
router.get('/me', verifyAccessTokenMiddleware, authController.me);
router.patch('/me', verifyAccessTokenMiddleware, authController.updateMe);
// Always the caller's own picture: the user comes from the access token, never the request.
router.put('/me/avatar', verifyAccessTokenMiddleware, uploadAvatar.single('avatar'), requireFile, authController.updateAvatar);
router.delete('/me/avatar', verifyAccessTokenMiddleware, authController.removeAvatar);
router.post('/verify-email', authRateLimit, authController.verifyEmail);
router.post('/verify-email/resend', authRateLimit, verifyAccessTokenMiddleware, authController.resendVerification);

// A rejected strategy (an email the teacher has not added, an unverified address, a provider
// error) yields no user. Send the visitor back to the frontend login with a clear error code
// instead of a silent bounce to a backend path that isn't a page, and log the reason.
function oauthCallbackHandler(strategy: 'github' | 'google') {
  return (req: Request, res: Response, next: NextFunction) => {
    const toLogin = (code: string) => res.redirect(`${process.env.FRONTEND_URL}/login?error=${code}`);
    passport.authenticate(strategy, { session: false }, (err: unknown, user?: unknown, info?: unknown) => {
      if (err) {
        console.error(`[oauth] ${strategy} sign-in failed:`, err);
        return toLogin('oauth_failed');
      }
      if (!user) {
        const code = oauthLoginErrorCode(info);
        console.warn(`[oauth] ${strategy} sign-in refused: ${code}`, (info as { message?: string } | undefined)?.message ?? '');
        return toLogin(code);
      }
      // req.user is typed as the JWT payload elsewhere; the OAuth flow puts the
      // full user here instead, so oauthCallback reads it via `as any`.
      req.user = user as any;
      return authController.oauthCallback(req, res).catch((e) => {
        console.error(`[oauth] ${strategy} could not start the session:`, e);
        toLogin('oauth_failed');
      });
    })(req, res, next);
  };
}

// The page the visitor came from travels through the provider as the OAuth `state` and comes
// back on the callback, where it is checked again before use.
function returnState(req: Request): { state?: string } {
  const next = sanitizeReturnPath(req.query.next);
  return next ? { state: next } : {};
}

router.get('/github', (req, res, next) =>
  passport.authenticate('github', { session: false, ...returnState(req) })(req, res, next));
router.get('/github/callback', oauthCallbackHandler('github'));

// prompt: 'select_account' forces Google's account chooser every time — without
// it, a rejected login (unregistered email) silently re-authenticates the same
// Google session on retry, making the "try again" button look broken.
router.get('/google', (req, res, next) =>
  passport.authenticate('google', { session: false, scope: ['email', 'profile'], prompt: 'select_account', ...returnState(req) })(req, res, next));
router.get('/google/callback', oauthCallbackHandler('google'));

export default router;
