// Message for the error code the backend puts on the login page address after a refused
// Google/GitHub sign-in. The wording is the same whatever the reason, so it never reveals
// whether an address is registered.
const MESSAGES: Record<string, string> = {
  oauth_unregistered: 'ההתחברות עם החשבון הזה לא הצליחה. אנא פני למורה.',
};

/** The message for a login-page error code, or null for a code that is not an OAuth failure. */
export function oauthErrorMessage(code: string | null): string | null {
  return (code && MESSAGES[code]) || null;
}
