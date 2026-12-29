/**
 * Finds the sign-in link a login CLI printed, so the page can open it in the
 * user's own browser (the CLI runs on the server and cannot).
 */

/**
 * A URL counts only once something follows it, so a link split across two
 * terminal chunks is never returned half-read. Escape and BEL end it too:
 * CLIs wrap links in terminal hyperlink (OSC 8) and cursor sequences.
 */
const TERMINATED_URL = /https:\/\/[^\s\x1b\x07"'<>]+(?=[\s\x1b\x07])/g;

/**
 * The first complete `https` URL in `output` whose host is exactly one of
 * `hosts`, or null when there is none (yet). Never throws.
 */
export function findAuthorizeUrl(output: string, hosts: readonly string[]): string | null {
  for (const [candidate] of output.matchAll(TERMINATED_URL)) {
    const url = URL.parse(candidate);
    if (url !== null && hosts.includes(url.host)) return candidate;
  }
  return null;
}
