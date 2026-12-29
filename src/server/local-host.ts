/**
 * Local-mode Host guard primitives: whether this process runs as a
 * single-machine local app (`IDEATOR_LOCAL=1`, set by `start.mjs`), and
 * whether a `Host` header addresses this machine (`localhost`,
 * `127.0.0.1`, or `[::1]`, each with an optional port).
 *
 * This module is deliberately import-free so the Next.js proxy
 * (`src/proxy.ts`) can use it without pulling in server modules.
 * A foreign Host in local mode is the DNS-rebinding shape: a web page
 * whose name resolves to 127.0.0.1 must not be able to talk to the app.
 */

/** Environment shape the guard reads (a subset of `process.env`). */
export type HostEnv = Readonly<Record<string, string | undefined>>;

/**
 * Whether local mode is on.
 * @returns true only for the exact value `IDEATOR_LOCAL=1`.
 */
export function isLocalMode(env: HostEnv = process.env): boolean {
  return env.IDEATOR_LOCAL === "1";
}

const LOCAL_HOSTNAMES: Record<string, true> = { localhost: true, "127.0.0.1": true };

function validPort(port: string): boolean {
  if (!/^\d+$/.test(port)) return false;
  const value = Number(port);
  return value >= 0 && value <= 65535;
}

/**
 * Whether a `Host` header value addresses this machine.
 * Accepted: `localhost`, `127.0.0.1`, `[::1]`, each with an optional
 * `:port` (bracketed form for IPv6). Case-insensitive. Everything else —
 * a missing or empty Host, subdomains of localhost, look-alike names,
 * unbracketed IPv6, malformed ports — is rejected.
 * @precondition none; any input (including null) is handled.
 */
export function isLocalHostHeader(host: string | null): boolean {
  if (host === null) return false;
  const value = host.trim().toLowerCase();
  if (value === "") return false;
  if (value.startsWith("[")) {
    const close = value.indexOf("]");
    if (close === -1) return false;
    if (value.slice(1, close) !== "::1") return false;
    const rest = value.slice(close + 1);
    return rest === "" || (rest.startsWith(":") && validPort(rest.slice(1)));
  }
  const colon = value.indexOf(":");
  if (colon !== -1) {
    if (value.indexOf(":", colon + 1) !== -1) return false;
    if (!validPort(value.slice(colon + 1))) return false;
    return LOCAL_HOSTNAMES[value.slice(0, colon)] === true;
  }
  return LOCAL_HOSTNAMES[value] === true;
}
