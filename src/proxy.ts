import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const publicRoutes = [
  "/login",
  "/signup",
  "/",
  "/forgot-password",
  "/widget",
  "/widget.js",
  "/bp-config",
  "/book",
  "/meet",
  "/m", // short links in campaign texts; they redirect to /meet
  "/demo", // a team member's own booking page
  "/schedule",
  "/unsubscribe",
  "/lead-form",
  "/terms",
  "/privacy",
  "/blog",
  "/pricing",
];

const EXPECTED_AUTH_ERRORS = new Set([
  "refresh_token_not_found",
  "refresh_token_already_used",
  "session_not_found",
  "session_missing",
]);

function isExpectedAuthError(error: { code?: string; name?: string; message?: string }) {
  if (EXPECTED_AUTH_ERRORS.has(error.code ?? "")) return true;
  if (error.name === "AuthSessionMissingError") return true;

  const message = String(error.message || "").toLowerCase();
  return message.includes("auth session missing") || message.includes("session missing");
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname === "/" &&
    request.nextUrl.searchParams.get("mode") === "fullscreen"
  ) {
    const companyId = request.nextUrl.searchParams.get("company");

    if (companyId) {
      const widgetUrl = request.nextUrl.clone();
      widgetUrl.pathname = `/widget/${encodeURIComponent(companyId)}`;
      widgetUrl.searchParams.delete("company");
      return NextResponse.redirect(widgetUrl);
    }
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.next({ request });
  }

  // Public pages (widget, booking, blog…) never need the session, so skip the
  // auth check for them entirely.
  const isPublic = publicRoutes.some(
    (route) => pathname === route || pathname.startsWith(route + "/"),
  );
  if (isPublic) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );
  // getClaims() refreshes the session cookie when needed and verifies the JWT
  // locally, instead of a network round trip to Supabase on every page load.
  const { data, error } = await supabase.auth.getClaims();
  const user = data?.claims;

  if (error && !isExpectedAuthError(error)) {
    console.error("[proxy] Unexpected auth error:", error.code, error.message);
  }

  if (request.cookies.has("superadmin_session")) {
    return supabaseResponse;
  }

  if (!user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|webm|mp4)$).*)",
  ],
};
