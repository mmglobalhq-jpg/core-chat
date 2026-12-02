"use client";

/**
 * Client-side auth gate + returning-token interceptor + approval gate. Wraps the
 * app in the root layout:
 *   - /login and /reset-password are public.
 *   - protected routes require a live Supabase session; anonymous -> /login.
 *   - an authenticated user whose public.profiles.is_approved is false is blocked
 *     with the PendingApproval card instead of the dashboard.
 * It is also the returning-token listener: a magic-link SIGNED_IN on /login is
 * forwarded to "/", and a PASSWORD_RECOVERY event is routed to /reset-password.
 *
 * Feature-only accounts (2026-12-02): a user who is not a full member but holds the
 * `trace` feature (a trace.mmglobal.us sign-up) is kept on /trace — any other page
 * redirects there. Like everything here this is UX; the API routes enforce it.
 */
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabaseClient";
import { PendingApproval } from "@/components/auth/PendingApproval";
import { TRACE_HOME, TRACE_PAGES, onTraceSite } from "@/lib/site";

const PUBLIC_ROUTES = ["/login", "/reset-password"];

type Access = "loading" | "anon" | "pending" | "trace" | "approved";

// Resolve the caller's access level: no session -> anon; otherwise read the
// user's own profile (RLS: profiles_select_own). is_approved -> full member;
// else the `trace` feature -> TRACE only; else pending.
async function resolveAccess(session: Session | null): Promise<Access> {
  if (!session) return "anon";
  const { data } = await supabase
    .from("profiles")
    .select("is_approved, features")
    .eq("id", session.user.id)
    .maybeSingle();
  const p = data as { is_approved?: boolean; features?: string[] | null } | null;
  if (p?.is_approved) return "approved";
  if (p?.features?.includes("trace")) return "trace";
  return "pending";
}

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [state, setState] = useState<Access>("loading");

  const isPublic = PUBLIC_ROUTES.includes(pathname);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      const next = await resolveAccess(data.session);
      if (active) setState(next);
    });
    const { data: sub } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!active) return;
      // Returning password-reset token: go set a new password.
      if (event === "PASSWORD_RECOVERY") {
        router.replace("/reset-password");
        return;
      }
      const next = await resolveAccess(session);
      if (active) setState(next);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [router]);

  useEffect(() => {
    // Anonymous on a protected route -> sign in. A signed-in user (approved OR
    // pending) on /login -> dashboard (where a pending user then sees the gate).
    if (state === "anon" && !isPublic) router.replace("/login");
    const home = state === "trace" || onTraceSite() ? TRACE_HOME : "/";
    if (state !== "loading" && state !== "anon" && pathname === "/login") {
      router.replace(home);
    }
    // A TRACE-only account sees nothing but TRACE.
    if (state === "trace" && !TRACE_PAGES.includes(pathname)) router.replace(TRACE_HOME);
  }, [state, isPublic, pathname, router]);

  // The TRACE site is its own product: its own tab title.
  useEffect(() => {
    if (onTraceSite()) document.title = "MBS TRACE";
  }, [pathname]);

  const tracePageOk = state !== "trace" || TRACE_PAGES.includes(pathname);

  // Public routes render immediately (auth screens must be reachable).
  if (isPublic) return <>{children}</>;

  // Hold the UI while resolving or redirecting a signed-out user.
  if (state === "loading" || state === "anon" || !tracePageOk) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div
          className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-foreground"
          role="status"
          aria-label="Loading"
        />
      </div>
    );
  }

  // Signed in but not yet approved -> block the dashboard.
  if (state === "pending") return <PendingApproval />;

  return <>{children}</>;
}
