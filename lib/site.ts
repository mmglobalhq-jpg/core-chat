/**
 * Which site a request or page is being served as. The same app serves two
 * hostnames through the one Cloudflare tunnel:
 *
 *   - chat.mmglobal.us  — the owner's full platform (chat, funds, REITs, ...).
 *   - trace.mmglobal.us — the standalone TRACE page for outside users, who sign up
 *     there and hold ONLY the `trace` feature (profiles.features).
 *
 * The hostname decides branding, where sign-ups are tagged (signup_app) and which
 * pages are reachable (middleware.ts). It is NOT the security boundary: every API
 * route re-checks the caller's own access server-side (lib/reqUser.ts), so a TRACE
 * user who signs in on chat.mmglobal.us still reaches nothing but TRACE.
 */

/** Features a non-member account can be granted. Extend here to share more pages. */
export const FEATURES = ["trace"] as const;
export type Feature = (typeof FEATURES)[number];

export const TRACE_HOME = "/trace";
/** Public origin of the TRACE site (middleware redirects must be absolute). */
export const TRACE_ORIGIN = "https://trace.mmglobal.us";

/** True when the Host is the TRACE site (any `trace.` hostname, port ignored). */
export function isTraceHost(host: string | null | undefined): boolean {
  const name = (host ?? "").split(",")[0].trim().split(":")[0].toLowerCase();
  return name.startsWith("trace.");
}

/** Browser-side: is this page being served as the TRACE site? */
export function onTraceSite(): boolean {
  return typeof window !== "undefined" && isTraceHost(window.location.hostname);
}

/**
 * Paths a TRACE-only user may load as pages. Everything else redirects to TRACE.
 * (Their API access is decided per route by requireUser's feature check.)
 */
export const TRACE_PAGES = ["/trace", "/login", "/reset-password"];
