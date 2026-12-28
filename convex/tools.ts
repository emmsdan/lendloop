import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { enqueue } from "./automation";
import { requireUser } from "./lib/auth";
import { currentLoan, openLoans } from "./lib/availability";
import { assertDate } from "./lib/dates";
import { appError } from "./lib/errors";
import { category, condition } from "./lib/validators";

const PAGE = 200;

const toolFields = {
  name: v.string(),
  category,
  condition,
  description: v.string(),
};

const toolView = v.object({
  _id: v.id("tools"),
  ...toolFields,
  ownerName: v.string(),
  trustedLender: v.boolean(),
  isMine: v.boolean(),
  /** Set while the tool is out; the date it is due back. */
  onLoanUntil: v.union(v.null(), v.string()),
});

function cleanFields(args: { name: string; description: string }) {
  const name = args.name.trim();
  const description = args.description.trim();
  if (name.length < 2 || name.length > 80) {
    throw appError("INVALID", "The name must be 2 to 80 characters.");
  }
  if (description.length > 500) {
    throw appError("INVALID", "The description can be at most 500 characters.");
  }
  return { name, description };
}

async function getListedTool(ctx: QueryCtx, toolId: Id<"tools">) {
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.removedAt !== undefined) {
    throw appError("NOT_FOUND", "That tool is no longer listed.");
  }
  return tool;
}

async function toView(ctx: QueryCtx, tool: Doc<"tools">, viewer: Doc<"users">, today: string) {
  const [owner, loans] = await Promise.all([ctx.db.get(tool.ownerId), openLoans(ctx, tool._id)]);
  return {
    _id: tool._id,
    name: tool.name,
    category: tool.category,
    condition: tool.condition,
    description: tool.description,
    ownerName: owner?.name ?? "Neighbor",
    trustedLender: owner?.trustedLender ?? false,
    isMine: tool.ownerId === viewer._id,
    onLoanUntil: currentLoan(loans, today)?.endDate ?? null,
  };
}

/**
 * The only function that works signed out. It returns name and category and
 * nothing else: no ids, no owner, no description.
 *
 * `today` is an argument because Convex caches queries, so reading the clock
 * inside one would go stale. It only affects what is displayed.
 */
export const listPublic = query({
  args: { today: v.string() },
  returns: v.array(v.object({ name: v.string(), category })),
  handler: async (ctx, { today }) => {
    assertDate(today);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_removed", (q) => q.eq("removedAt", undefined))
      .order("desc")
      .take(60);
    const loans = await Promise.all(tools.map((tool) => openLoans(ctx, tool._id)));
    return tools
      .filter((_, i) => currentLoan(loans[i], today) === null)
      .map(({ name, category }) => ({ name, category }));
  },
});

export const list = query({
  args: { today: v.string(), category: v.optional(category) },
  returns: v.array(toolView),
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    assertDate(args.today);
    const wanted = args.category;
    const tools = wanted
      ? await ctx.db
          .query("tools")
          .withIndex("by_removed_category", (q) =>
            q.eq("removedAt", undefined).eq("category", wanted),
          )
          .order("desc")
          .take(PAGE)
      : await ctx.db
          .query("tools")
          .withIndex("by_removed", (q) => q.eq("removedAt", undefined))
          .order("desc")
          .take(PAGE);
    return await Promise.all(tools.map((tool) => toView(ctx, tool, viewer, args.today)));
  },
});

export const listMine = query({
  args: { today: v.string() },
  returns: v.array(toolView),
  handler: async (ctx, { today }) => {
    const viewer = await requireUser(ctx);
    assertDate(today);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", viewer._id).eq("removedAt", undefined))
      .order("desc")
      .take(PAGE);
    return await Promise.all(tools.map((tool) => toView(ctx, tool, viewer, today)));
  },
});

export const create = mutation({
  args: toolFields,
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ownerId: viewer._id,
      category: args.category,
      condition: args.condition,
      ...cleanFields(args),
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  returns: v.null(),
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    const tool = await getListedTool(ctx, args.toolId);
    if (tool.ownerId !== viewer._id) {
      throw appError("FORBIDDEN", "You can only edit your own listings.");
    }
    await ctx.db.patch(tool._id, {
      category: args.category,
      condition: args.condition,
      ...cleanFields(args),
    });
    return null;
  },
});

/** Owners remove their own listings; admins can remove any. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, { toolId }) => {
    const viewer = await requireUser(ctx);
    const tool = await getListedTool(ctx, toolId);
    if (tool.ownerId !== viewer._id && viewer.role !== "admin") {
      throw appError("FORBIDDEN", "You can only remove your own listings.");
    }
    if (viewer.role !== "admin" && (await openLoans(ctx, toolId)).length > 0) {
      throw appError("CONFLICT", "Mark the open loan as returned before removing this tool.");
    }
    await ctx.db.patch(toolId, { removedAt: Date.now() });
    await declinePending(ctx, toolId);
    return null;
  },
});

async function declinePending(ctx: MutationCtx, toolId: Id<"tools">) {
  const pending = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "requested"))
    .collect();
  for (const loan of pending) {
    await ctx.db.patch(loan._id, { status: "declined" });
    await enqueue(ctx, loan._id, "loan.declined");
  }
}
