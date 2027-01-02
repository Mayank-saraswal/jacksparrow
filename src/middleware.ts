import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import {
  type NextFetchEvent,
  type NextRequest,
  NextResponse,
} from "next/server";

/**
 * Routes that require an authenticated Clerk session. Only team tools need a workspace.
 *
 * The Corsair webhook endpoint (/api/webhooks/corsair) and the Inngest endpoint
 * are intentionally left public — they are called by external services and do
 * their own verification.
 */
const isProtectedRoute = createRouteMatcher([
  "/integrations(.*)",
  "/api/integrations(.*)",
  "/team(.*)",
  "/settings(.*)",
  "/dashboard(.*)",
  "/activity(.*)",
  "/automations(.*)",
  "/subscriptions(.*)",
  "/inbox(.*)",
  "/calendar(.*)",
  "/scheduled(.*)",
]);

const withClerk = clerkMiddleware(async (auth, req) => {
  if (isProtectedRoute(req)) {
    await auth.protect();

    // Personal tools work before organization onboarding.
    const { orgId } = await auth();
    if (!orgId && /^\/team(?:\/|$)/.test(req.nextUrl.pathname)) {
      const onboardingUrl = new URL("/onboarding", req.url);
      return NextResponse.redirect(onboardingUrl);
    }
  }
});

// A public-only release can serve a local planner while the source database
// is unavailable. Providers must see retryable failures, never a false receipt.
export default function middleware(req: NextRequest, event: NextFetchEvent) {
  const stage = process.env.HEDWIGS_BUILD_STAGE;
  const path = req.nextUrl.pathname;
  const probe = path === "/api/health" && ["GET", "HEAD"].includes(req.method);
  if (
    (stage === "verify" && !probe) ||
    (stage === "active" &&
      !probe &&
      req.nextUrl.hostname !== "www.hedwigs.site")
  ) {
    return NextResponse.json(
      { ok: false, mode: "maintenance" },
      {
        status: 503,
        headers: { "Cache-Control": "no-store", "Retry-After": "300" },
      },
    );
  }
  if (process.env.HEDWIGS_PUBLIC_ONLY !== "1") {
    // Public, boolean-only probe. Don't rewrite IP-address probes via Clerk.
    if (probe) return NextResponse.next();
    // Pub/Sub authenticates a service account, never a Clerk session.
    // Each exact service endpoint verifies its own proof before any lookup.
    if (/^\/api\/webhooks\/(gmail|calendar|github|outlook)\/?$/.test(path)) return NextResponse.next();
    return withClerk(req, event);
  }
  const { pathname } = req.nextUrl;
  if (["GET", "HEAD"].includes(req.method)) {
    if (["/", "/terms", "/privacy"].includes(pathname))
      return NextResponse.next();
    if (!/^\/(?:api|trpc)(?:\/|$)/.test(pathname))
      return NextResponse.redirect(new URL("/", req.url));
  }
  return NextResponse.json(
    { ok: false, mode: "planner" },
    {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "3600" },
    },
  );
}

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Dynamic app segments can end in an apparent static extension.
    "/dashboard/c/:path*",
    "/sign-in/:path*",
    "/sign-up/:path*",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
