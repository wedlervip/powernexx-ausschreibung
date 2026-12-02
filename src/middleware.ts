import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const open = path.startsWith("/freigabe") || path.startsWith("/api/freigabe") || path === "/api/health" || path === "/api/hooks/inbox" || path === "/mock-feg.html";
  const password = process.env.APP_PASSWORD;
  if (password && !open) {
    const header = request.headers.get("authorization") || "";
    const expected = `Basic ${btoa(`${process.env.APP_USER || "powernexx"}:${password}`)}`;
    if (header !== expected) {
      return new NextResponse("Anmeldung nötig.", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="PowerNexx"' } });
    }
  }
  const apiKey = process.env.API_KEY;
  if (apiKey && path.startsWith("/api") && !open && path !== "/api/openapi") {
    if (request.headers.get("x-api-key") !== apiKey) {
      return NextResponse.json({ error: "API-Schlüssel fehlt oder ist falsch." }, { status: 401 });
    }
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"] };
