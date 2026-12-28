import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const isPublic = createRouteMatcher(["/"]);

// This only saves signed-out visitors a pointless page load. The rules that
// protect data are in the Convex functions.
export default clerkMiddleware(async (auth, request) => {
  if (!isPublic(request)) await auth.protect();
});

export const config = {
  matcher: ["/((?!_next|.*\\.(?:ico|svg|png|css|js|map|txt)$).*)", "/__clerk/:path*"],
};
