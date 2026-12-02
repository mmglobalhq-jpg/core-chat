import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminAuth";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { FEATURES, type Feature } from "@/lib/site";

export const dynamic = "force-dynamic";

/**
 * Grant or revoke one feature (e.g. `trace`) on a user's profile (admin-only).
 * body: { userId, feature, grant: boolean }
 *
 * This never touches is_approved: a feature grant gives that one page and nothing
 * else (lib/reqUser.ts). Full membership is still granted only by the signed
 * approval link for a chat.mmglobal.us sign-up.
 */
export async function POST(request: Request) {
  const gate = await requireAdmin(request);
  if ("error" in gate) return gate.error;

  const { userId, feature, grant } = (await request.json().catch(() => ({}))) as {
    userId?: string;
    feature?: string;
    grant?: boolean;
  };
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 });
  if (!FEATURES.includes(feature as Feature)) {
    return NextResponse.json({ error: `feature must be one of: ${FEATURES.join(", ")}` }, { status: 400 });
  }

  const admin = getSupabaseAdmin();
  const { data, error } = await admin.from("profiles").select("features").eq("id", userId).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "No such user" }, { status: 404 });

  const current = ((data as { features?: string[] | null }).features ?? []).filter((f) => f !== feature);
  const next = grant ? [...current, feature as string] : current;
  const { error: upErr } = await admin.from("profiles").update({ features: next }).eq("id", userId);
  if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });
  return NextResponse.json({ ok: true, features: next });
}
