import { NextResponse, type NextRequest } from "next/server";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Edge security middleware:
 * Protects all cookie-authenticated mutating `/api/*` endpoints from Cross-Site Request Forgery (CSRF)
 * while allowing signed third-party webhooks (`/api/webhooks/*`) and B2B API-key calls.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/") && MUTATING_METHODS.has(request.method)) {
    // Allow signed external webhooks (SePay, locker providers) & B2B API-key integrations
    const isExternalWebhook = pathname.startsWith("/api/webhooks/");
    const hasB2bApiKey = Boolean(request.headers.get("x-uniway-api-key"));

    if (!isExternalWebhook && !hasB2bApiKey) {
      const secFetchSite = request.headers.get("sec-fetch-site");
      if (secFetchSite === "cross-site") {
        return NextResponse.json(
          { error: "Yêu cầu bị từ chối để bảo vệ phiên đăng nhập (Cross-Site Request Blocked)." },
          { status: 403 }
        );
      }

      const origin = request.headers.get("origin");
      if (origin) {
        const expectedHost = (
          request.headers.get("x-forwarded-host") ||
          request.headers.get("host") ||
          ""
        )
          .split(",")[0]
          ?.trim()
          .toLowerCase();

        let originHost = "";
        try {
          originHost = new URL(origin).host.toLowerCase();
        } catch {
          return NextResponse.json(
            { error: "Header Origin không hợp lệ." },
            { status: 403 }
          );
        }

        if (expectedHost && originHost !== expectedHost) {
          return NextResponse.json(
            { error: "Yêu cầu khác nguồn bị chặn bởi lớp bảo vệ CSRF của UniWay." },
            { status: 403 }
          );
        }
      }
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*"],
};
