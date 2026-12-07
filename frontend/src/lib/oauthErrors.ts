// Message for the error code the backend puts on the login page address after a refused
// Google/GitHub sign-in (no registered user matches the provider address).
const MESSAGES: Record<string, string> = {
  oauth_unregistered:
    'החשבון הזה אינו רשום במערכת. פני למורה כדי שתוסיף אותך. ' +
    'לניסיון עם חשבון Google אחר - לחצי שוב, ייפתח מסך בחירת חשבון. ' +
    'לניסיון עם חשבון GitHub אחר, ייתכן שתצטרכי להתנתק מהחשבון הזה גם באתר GitHub עצמו.',
};

/** The message for a login-page error code, or null for a code that is not an OAuth failure. */
export function oauthErrorMessage(code: string | null): string | null {
  return (code && MESSAGES[code]) || null;
}
