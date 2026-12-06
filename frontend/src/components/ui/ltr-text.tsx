import type { ReactNode } from 'react';

/**
 * Left-to-right data (an email address, a username) shown inside Hebrew text.
 * It is isolated from the surrounding right-to-left run, so an address made
 * only of digits and symbols is no longer shown back to front.
 */
export function LtrText({ children, className }: { children: ReactNode; className?: string }) {
  return <bdi dir="ltr" className={className}>{children}</bdi>;
}
