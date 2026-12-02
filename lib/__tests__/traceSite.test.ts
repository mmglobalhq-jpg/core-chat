import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { isTraceHost } from "@/lib/site";

// trace.mmglobal.us is the same app narrowed to TRACE. The middleware is tidiness,
// not the boundary (requireUser is), but a regression here would show outside users
// the chat shell, so pin it.

function hit(host: string, path: string) {
  return middleware(new NextRequest(`http://core-chat:3000${path}`, { headers: { host } }));
}

describe("isTraceHost", () => {
  it.each([
    ["trace.mmglobal.us", true],
    ["trace.mmglobal.us:443", true],
    ["TRACE.mmglobal.us", true],
    ["chat.mmglobal.us", false],
    ["localhost:3000", false],
    ["", false],
  ])("%s -> %s", (h, want) => expect(isTraceHost(h)).toBe(want));
});

describe("middleware on trace.mmglobal.us", () => {
  it.each(["/", "/funds", "/reits", "/notes", "/settings/admin", "/knowledge", "/audiobooks"])(
    "%s redirects to the absolute TRACE URL",
    (path) => {
      const res = hit("trace.mmglobal.us", path);
      expect(res.status).toBe(307);
      // Absolute, fixed origin: Next rejects a relative Location from middleware (500),
      // and nextUrl would carry the container's internal origin.
      expect(res.headers.get("location")).toBe("https://trace.mmglobal.us/trace");
    },
  );

  it.each(["/trace", "/login", "/reset-password", "/api/trace/lookup", "/api/trace/trades"])(
    "%s is served",
    (path) => {
      const res = hit("trace.mmglobal.us", path);
      expect(res.headers.get("x-middleware-next")).toBe("1");
    },
  );

  it.each(["/api/intent", "/api/funds/list", "/api/admin/users", "/api/kb/chat", "/api/notes"])(
    "%s answers 404",
    (path) => expect(hit("trace.mmglobal.us", path).status).toBe(404),
  );
});

describe("middleware on chat.mmglobal.us", () => {
  it.each(["/", "/funds", "/api/intent", "/trace"])("%s passes through untouched", (path) => {
    expect(hit("chat.mmglobal.us", path).headers.get("x-middleware-next")).toBe("1");
  });

  it("ignores a client-supplied X-Forwarded-Host", () => {
    const res = middleware(
      new NextRequest("http://core-chat:3000/funds", {
        headers: { host: "chat.mmglobal.us", "x-forwarded-host": "trace.mmglobal.us" },
      }),
    );
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });
});
