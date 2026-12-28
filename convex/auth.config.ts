import type { AuthConfig } from "convex/server";

export default {
  providers: [
    {
      // Set with `npx convex env set CLERK_JWT_ISSUER_DOMAIN https://...`
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN!,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
