/**
 * trace.mmglobal.us serves this same app, narrowed to the TRACE page.
 *
 * On the TRACE hostname only the TRACE page, the auth pages, the TRACE API and
 * static assets are served; "/" and every other page redirect to /trace, and every
 * other /api route answers 404. On any other hostname this middleware does nothing.
 *
 * Only the Host header is read (cloudflared forwards the visitor's own Host), never
 * X-Forwarded-Host, which a client can set. Redirects go to the FIXED TRACE_ORIGIN:
 * behind the tunnel request.nextUrl carries the container's internal origin
 * (core-chat:3000), and Next.js rejects a relative Location from middleware with a
 * 500 ("Invalid URL" — found in the :3999 boot test; a unit test had passed it).
 *
 * This is tidiness and defence in depth, not the boundary: each API route checks
 * the caller's own access server-side (lib/reqUser.ts), whatever hostname it came
 * in on.
 */
import { NextResponse, type NextRequest } from "next/server";
import { TRACE_HOME, TRACE_ORIGIN, TRACE_PAGES, isTraceHost } from "@/lib/site";

export function middleware(request: NextRequest) {
  if (!isTraceHost(request.headers.get("host"))) return NextResponse.next();

  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    return pathname.startsWith("/api/trace/")
      ? NextResponse.next()
      : NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (TRACE_PAGES.includes(pathname)) return NextResponse.next();

  return NextResponse.redirect(`${TRACE_ORIGIN}${TRACE_HOME}`, 307);
}

export const config = {
  // Everything except Next's own assets and root-level static files (icons,
  // manifest, robots). Those carry no data and the login page needs them.
  matcher: ["/((?!_next/|favicon\\.ico|apple-icon\\.png|icon|manifest\\.webmanifest|robots\\.txt).*)"],
};
