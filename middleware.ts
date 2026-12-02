/**
 * trace.mmglobal.us serves this same app, narrowed to the TRACE page.
 *
 * On the TRACE hostname only the TRACE page, the auth pages, the TRACE API and
 * static assets are served; "/" and every other page redirect to /trace, and every
 * other /api route answers 404. On any other hostname this middleware does nothing.
 *
 * Only the Host header is read (cloudflared forwards the visitor's own Host), never
 * X-Forwarded-Host, which a client can set. The redirect uses a RELATIVE Location:
 * behind the tunnel, request.nextUrl carries the container's internal origin, so an
 * absolute redirect built from it would send visitors to core-chat:3000.
 *
 * This is tidiness and defence in depth, not the boundary: each API route checks
 * the caller's own access server-side (lib/reqUser.ts), whatever hostname it came
 * in on.
 */
import { NextResponse, type NextRequest } from "next/server";
import { TRACE_HOME, TRACE_PAGES, isTraceHost } from "@/lib/site";

export function middleware(request: NextRequest) {
  if (!isTraceHost(request.headers.get("host"))) return NextResponse.next();

  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    return pathname.startsWith("/api/trace/")
      ? NextResponse.next()
      : NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (TRACE_PAGES.includes(pathname)) return NextResponse.next();

  return new NextResponse(null, { status: 307, headers: { Location: TRACE_HOME } });
}

export const config = {
  // Everything except Next's own assets and root-level static files (icons,
  // manifest, robots). Those carry no data and the login page needs them.
  matcher: ["/((?!_next/|favicon\\.ico|apple-icon\\.png|icon|manifest\\.webmanifest|robots\\.txt).*)"],
};
