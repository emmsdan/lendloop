import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getViewer, requireAdmin } from "./lib/auth";
import { appError } from "./lib/errors";
import { role } from "./lib/validators";

/**
 * Creates or refreshes the caller's row after sign-in. It takes no arguments:
 * everything comes from the verified token, and role is never touched here.
 */
export const ensure = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw appError("UNAUTHENTICATED", "Please sign in first.");

    // Neighbors only ever see a first name, so that is all we keep.
    const name = identity.givenName || identity.name?.split(" ")[0] || "Neighbor";
    const email = identity.emailVerified === false ? undefined : identity.email;

    const existing = await getViewer(ctx);
    if (!existing) {
      await ctx.db.insert("users", {
        tokenIdentifier: identity.tokenIdentifier,
        name,
        email,
        role: "user",
        trustedLender: false,
      });
    } else if (existing.name !== name || existing.email !== email) {
      await ctx.db.patch(existing._id, { name, email });
    }
    return null;
  },
});

export const me = query({
  args: {},
  returns: v.union(v.null(), v.object({ name: v.string(), role, trustedLender: v.boolean() })),
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    return user && { name: user.name, role: user.role, trustedLender: user.trustedLender };
  },
});

export const listForAdmin = query({
  args: {},
  returns: v.array(
    v.object({ _id: v.id("users"), name: v.string(), role, trustedLender: v.boolean() }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").order("desc").take(200);
    return users.map(({ _id, name, role, trustedLender }) => ({ _id, name, role, trustedLender }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get(userId))) throw appError("NOT_FOUND", "That neighbor no longer exists.");
    await ctx.db.patch(userId, { trustedLender: trusted });
    return null;
  },
});

/**
 * Internal, so no browser can call it. An operator promotes the first admin:
 * npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
 */
export const setRole = internalMutation({
  args: { email: v.string(), role },
  returns: v.null(),
  handler: async (ctx, args) => {
    const matches = (await ctx.db.query("users").collect()).filter((u) => u.email === args.email);
    if (matches.length !== 1) throw new Error(`Expected one user, found ${matches.length}`);
    await ctx.db.patch(matches[0]._id, { role: args.role });
    return null;
  },
});
