import { prisma } from '../config/prisma';
import { findUserByEmail } from './auth.service';
import { adoptProviderAvatar } from './provider-avatar.service';

export type OAuthProvider = 'google' | 'github';

/** Why a sign-in through a provider was refused; mapped to a message on the login page. */
export type OAuthFailure = 'unregistered' | 'no_email' | 'email_unverified';

export type OAuthResult =
  | { ok: true; user: NonNullable<Awaited<ReturnType<typeof findUserByEmail>>> }
  | { ok: false; reason: OAuthFailure };

interface ProviderEmail { value?: string; verified?: boolean | string; primary?: boolean }
interface ProviderProfile { id: string; emails?: ProviderEmail[]; photos?: { value?: string }[] }

const GMAIL_DOMAINS = ['gmail.com', 'googlemail.com'];

// Providers report the flag as a boolean or as the string "true"/"false"; an absent flag is unknown.
const isExplicitlyUnverified = (e: ProviderEmail) => e.verified === false || e.verified === 'false';

/** Gmail ignores dots and "+tags" in the local part, and googlemail.com is the same mailbox. */
export function gmailKey(email: string): string | null {
  const [local, domain] = email.trim().toLowerCase().split('@');
  if (!local || !domain || !GMAIL_DOMAINS.includes(domain)) return null;
  return `${local.split('+')[0]!.replace(/\./g, '')}@gmail.com`;
}

/**
 * Finds the account an address belongs to: an exact match ignoring letter case first, then a
 * Gmail address written differently (dots, "+tag", googlemail.com) when exactly one account matches.
 */
async function findAccountForEmail(email: string) {
  const exact = await findUserByEmail(email);
  if (exact) return exact;

  const key = gmailKey(email);
  if (!key) return null;
  const candidates = await prisma.user.findMany({
    where: { OR: GMAIL_DOMAINS.map((d) => ({ email: { endsWith: `@${d}`, mode: 'insensitive' as const } })) },
    select: { id: true, email: true },
  });
  const matches = candidates.filter((c) => gmailKey(c.email) === key);
  if (matches.length !== 1) return null;
  return findUserByEmail(matches[0]!.email);
}

/**
 * Matches a provider's profile to an account the teacher has already added. Never creates one.
 * Every address the provider vouches for is tried, primary first, so a student whose registered
 * address is not the provider's first one still gets in.
 */
export async function signInWithProvider(provider: OAuthProvider, profile: ProviderProfile): Promise<OAuthResult> {
  const all = (profile.emails ?? []).filter((e) => typeof e.value === 'string' && e.value.trim());
  if (all.length === 0) return { ok: false, reason: 'no_email' };

  const trusted = all.filter((e) => !isExplicitlyUnverified(e)).sort((a, b) => Number(!!b.primary) - Number(!!a.primary));
  if (trusted.length === 0) return { ok: false, reason: 'email_unverified' };

  for (const { value } of trusted) {
    const user = await findAccountForEmail(value!);
    if (!user) continue;
    // The provider vouches for the address, so it counts as verified.
    if (!user.oauthProvider || !user.emailVerifiedAt) {
      await prisma.user.update({
        where: { id: user.id },
        data: {
          ...(!user.oauthProvider ? { oauthProvider: provider, oauthId: profile.id } : {}),
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        },
      });
    }
    if (provider === 'google') await adoptProviderAvatar(user, profile.photos?.[0]?.value);
    return { ok: true, user };
  }
  return { ok: false, reason: 'unregistered' };
}
