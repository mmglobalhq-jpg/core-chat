/**
 * Server-side gate for authenticated (non-admin) API routes: verifies the caller's
 * Supabase access token (Bearer) with the service_role client, then requires the
 * account to be APPROVED (`profiles.is_approved`), and returns the user.
 *
 * The approval check is the point. Signup is open on the chat project, so a valid
 * token proves only that someone confirmed an email address. AuthGuard shows such an
 * account the "pending approval" screen, but that is browser UX — the account's own
 * Bearer token reached every route behind this gate directly until 2026-10-25. This
 * function, not AuthGuard, is the security boundary.
 *
 * Feature access (2026-12-02). `is_approved` means a FULL member: everything. An
 * account that is not a member may instead hold individual features in
 * `profiles.features` (today only `trace`, for trace.mmglobal.us sign-ups). A route
 * admits such an account ONLY if it passes that feature explicitly:
 *
 *     await requireUser(request, { feature: "trace" })
 *
 * A route that passes no feature stays members-only — so every existing route is
 * closed to feature-only accounts by default, with no change to it.
 *
 * Fails closed: if the approval lookup itself errors, the request is refused (503)
 * rather than admitted.
 */
import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import type { Feature } from "@/lib/site";

/** `member` is true for a full (is_approved) account, false for a feature-only one. */
type Gate = { user: User; token: string; member: boolean } | { error: NextResponse };

export async function requireUser(
  request: Request,
  opts: { feature?: Feature } = {},
): Promise<Gate> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const admin = getSupabaseAdmin();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("is_approved, features")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError) {
    return {
      error: NextResponse.json({ error: "Could not verify account approval" }, { status: 503 }),
    };
  }
  const p = profile as { is_approved?: boolean; features?: unknown } | null;
  if (p?.is_approved === true) return { user: data.user, token, member: true };

  if (opts.feature && Array.isArray(p?.features) && p.features.includes(opts.feature)) {
    return { user: data.user, token, member: false };
  }
  return { error: NextResponse.json({ error: "Account pending approval" }, { status: 403 }) };
}
