import { Request, Response } from 'express';
import * as authService from '../services/auth.service';
import * as emailVerification from '../services/email-verification.service';
import * as avatarService from '../services/avatar.service';
import * as sessionService from '../services/session.service';
import { REFRESH_COOKIE, signAccessToken, signRefreshToken, verifyRefreshToken } from '../utils/jwt';
import { sendError } from '../utils/http';
import { sanitizeReturnPath } from '../utils/return-path';

const isProd = process.env.NODE_ENV === 'production';
const REFRESH_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days

// One source of truth for the refresh cookie's attributes, used for both setting
// and clearing it — the browser only deletes a cookie when the clear call uses the
// same attributes. In production the SPA is served from a different origin (Vercel)
// than the API, so the cookie must be SameSite=None + Secure to be sent at all; in
// development everything is same-origin, so SameSite=Lax without Secure works over
// plain http.
const refreshCookieOptions = {
  httpOnly: true,
  secure: isProd,
  sameSite: isProd ? ('none' as const) : ('lax' as const),
  path: '/',
};

type SessionUser = { id: string; role: string; mustChangePassword: boolean; tokenVersion: number };

/**
 * Starts (or renews) a session: sets the refresh cookie and returns a fresh
 * access token. Both tokens remember the user's tokenVersion so a later
 * password change or "sign out other devices" revokes them; the access token
 * also carries the temporary password flag the auth middleware enforces.
 */
function issueSession(res: Response, user: SessionUser): string {
  const refreshToken = signRefreshToken({ userId: user.id, role: user.role, tokenVersion: user.tokenVersion });
  res.cookie(REFRESH_COOKIE, refreshToken, { ...refreshCookieOptions, maxAge: REFRESH_MAX_AGE });
  return signAccessToken({
    userId: user.id,
    role: user.role,
    tokenVersion: user.tokenVersion,
    ...(user.mustChangePassword ? { mustChangePassword: true } : {}),
  });
}

export async function login(req: Request, res: Response): Promise<void> {
  try {
    const { email, password } = req.body ?? {};
    const user = await authService.loginWithPassword(email, password);
    const accessToken = issueSession(res, user);

    res.json({ success: true, data: { user: authService.toUserDTO(user), accessToken } });
  } catch (err: any) {
    sendError(res, err, 401);
  }
}

export async function refresh(req: Request, res: Response): Promise<void> {
  try {
    const token = req.cookies?.refreshToken;
    if (!token) { res.status(401).json({ success: false, error: 'אינך מחובר. אנא התחברו מחדש.' }); return; }

    const payload = verifyRefreshToken(token);
    const user = await authService.getUserById(payload.userId);
    if (!user) { res.status(401).json({ success: false, error: 'המשתמש לא נמצא' }); return; }
    // Signed before the last password change — that session was revoked.
    // Tokens from before versioning carry none and count as version 0.
    if ((payload.tokenVersion ?? 0) !== user.tokenVersion) {
      res.clearCookie(REFRESH_COOKIE, refreshCookieOptions);
      res.status(401).json({ success: false, error: 'הסיסמה הוחלפה. אנא התחברו מחדש.' });
      return;
    }

    const accessToken = issueSession(res, user);

    res.json({ success: true, data: { accessToken } });
  } catch {
    res.status(401).json({ success: false, error: 'החיבור פג תוקף. אנא התחברו מחדש.' });
  }
}

export async function logout(_req: Request, res: Response): Promise<void> {
  res.clearCookie(REFRESH_COOKIE, refreshCookieOptions);
  res.json({ success: true, data: null });
}

export async function changePassword(req: Request, res: Response): Promise<void> {
  try {
    const { currentPassword, newPassword } = req.body ?? {};
    await authService.changePassword(req.user!.userId, currentPassword, newPassword);
    // Other sessions were revoked by the change; this one continues on a new
    // token that no longer carries the temporary-password flag.
    const user = await authService.getUserById(req.user!.userId);
    const accessToken = user ? issueSession(res, user) : null;
    res.json({ success: true, data: { accessToken } });
  } catch (err: any) {
    sendError(res, err, 400);
  }
}

export async function logoutOtherDevices(req: Request, res: Response): Promise<void> {
  try {
    await sessionService.revokeAllSessions(req.user!.userId);
    // Every session was revoked; this device continues on a new one.
    const user = await authService.getUserById(req.user!.userId);
    if (!user) { res.status(404).json({ success: false, error: 'המשתמש לא נמצא' }); return; }
    res.json({ success: true, data: { accessToken: issueSession(res, user) } });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  // Answered before the work is done, so the response time can't reveal whether
  // the email exists (a registered one costs a database write and a queue job).
  res.json({ success: true, data: null });
  try {
    await authService.requestPasswordReset(req.body?.email);
  } catch (err) {
    console.error('forgotPassword error:', err);
  }
}

export async function resetPasswordWithToken(req: Request, res: Response): Promise<void> {
  try {
    const { token, newPassword } = req.body ?? {};
    await authService.resetPasswordWithToken(token, newPassword);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err, 400);
  }
}

export async function updateMe(req: Request, res: Response): Promise<void> {
  try {
    const { name, email, githubUsername, emailNotifications } = req.body ?? {};
    const user = await authService.updateProfile(req.user!.userId, { name, email, githubUsername, emailNotifications });
    res.json({ success: true, data: { user: authService.toUserDTO(user) } });
  } catch (err: any) {
    sendError(res, err);
  }
}

/** Replaces the signed-in user's own profile picture; there is no way to name another user. */
export async function updateAvatar(req: Request, res: Response): Promise<void> {
  try {
    await avatarService.setAvatar(req.user!.userId, req.file!.buffer);
    await sendCurrentUser(req, res);
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function removeAvatar(req: Request, res: Response): Promise<void> {
  try {
    await avatarService.removeAvatar(req.user!.userId);
    await sendCurrentUser(req, res);
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function verifyEmail(req: Request, res: Response): Promise<void> {
  try {
    await emailVerification.verifyEmail(String(req.body?.token ?? ''));
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err, 400);
  }
}

export async function resendVerification(req: Request, res: Response): Promise<void> {
  try {
    await emailVerification.sendEmailVerification(req.user!.userId);
    res.json({ success: true, data: null });
  } catch (err: any) {
    sendError(res, err);
  }
}

export async function me(req: Request, res: Response): Promise<void> {
  try {
    await sendCurrentUser(req, res);
  } catch (err: any) {
    sendError(res, err);
  }
}

/** Responds with the signed-in user as the client keeps her, or 404 if the account is gone. */
async function sendCurrentUser(req: Request, res: Response): Promise<void> {
  const user = await authService.getUserById(req.user!.userId);
  if (!user) { res.status(404).json({ success: false, error: 'המשתמש לא נמצא' }); return; }
  res.json({ success: true, data: { user: authService.toUserDTO(user) } });
}

export async function oauthCallback(req: Request, res: Response): Promise<void> {
  const user = req.user as any;
  const accessToken = issueSession(res, user);

  // The page she was heading to before signing in comes back as the OAuth state.
  const next = sanitizeReturnPath(req.query.state);
  const nextParam = next ? `&next=${encodeURIComponent(next)}` : '';
  res.redirect(`${process.env.OAUTH_SUCCESS_REDIRECT}?token=${accessToken}${nextParam}`);
}



