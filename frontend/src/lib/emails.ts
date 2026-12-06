/** Pulls the email addresses out of free text (one per line, or separated by commas / semicolons), dropping anything that is not an address. */
export function parseEmailList(text: string): string[] {
  return text
    .split(/[\n,;\r]+/)
    .map((part) => part.trim())
    .filter((part) => /\S+@\S+\.\S+/.test(part));
}
