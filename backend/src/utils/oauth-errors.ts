// Query-string code the login page turns into a message, by the reason a provider sign-in was
// refused. A provider the user simply backed out of (access_denied) has no reason of ours.
export function oauthLoginErrorCode(info: unknown): string {
  const reason = (info as { message?: string } | undefined)?.message;
  switch (reason) {
    case 'unregistered': return 'oauth_unregistered';
    case 'no_email': return 'oauth_no_email';
    case 'email_unverified': return 'oauth_email_unverified';
    default: return 'oauth_cancelled';
  }
}
