// Messages for the error codes the backend puts on the login page address after a failed
// Google/GitHub sign-in.
const MESSAGES: Record<string, string> = {
  oauth_unregistered:
    'החשבון הזה אינו רשום במערכת. פני למורה כדי שתוסיף אותך. ' +
    'לניסיון עם חשבון Google אחר - לחצי שוב, ייפתח מסך בחירת חשבון. ' +
    'לניסיון עם חשבון GitHub אחר, ייתכן שתצטרכי להתנתק מהחשבון הזה גם באתר GitHub עצמו.',
  oauth_email_unverified:
    'כתובת המייל בחשבון הזה לא מאומתת אצל הספק (Google או GitHub), ולכן אי אפשר להתחבר איתה. ' +
    'אפשר לאמת את הכתובת בחשבון עצמו, או להיכנס עם אימייל וסיסמא.',
  oauth_no_email:
    'לא התקבלה כתובת מייל מהחשבון. ב-GitHub יש לאפשר כתובת מייל גלויה בהגדרות החשבון, או להיכנס עם אימייל וסיסמא.',
  oauth_cancelled: 'ההתחברות בוטלה. אפשר ללחוץ שוב, או להיכנס עם אימייל וסיסמא.',
  oauth_failed:
    'ההתחברות עם החשבון לא הצליחה בגלל תקלה. אפשר לנסות שוב, או להיכנס עם אימייל וסיסמא. אם זה חוזר - פני למורה.',
};

/** The message for a login-page error code, or null for a code that is not an OAuth failure. */
export function oauthErrorMessage(code: string | null): string | null {
  return (code && MESSAGES[code]) || null;
}
