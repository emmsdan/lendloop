import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { enqueue } from "./automation";
import { requireAdmin, requireUser } from "./lib/auth";
import { openLoans, overlaps } from "./lib/availability";
import { addDays, assertDate, daysBetween, utcToday } from "./lib/dates";
import { appError } from "./lib/errors";
import { eventStatus, eventType, loanStatus } from "./lib/validators";

const PAGE = 200;
const MAX_LOAN_DAYS = 30;
const MAX_DAYS_AHEAD = 90;

const loanView = v.object({
  _id: v.id("loans"),
  toolName: v.string(),
  lenderName: v.string(),
  borrowerName: v.string(),
  startDate: v.string(),
  endDate: v.string(),
  status: loanStatus,
  /** What the automation did for this loan, newest first. */
  activity: v.array(v.object({ type: eventType, status: eventStatus, at: v.number() })),
});

async function toView(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, lender, borrower, events] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.ownerId),
    ctx.db.get(loan.borrowerId),
    ctx.db
      .query("automationEvents")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .take(5),
  ]);
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Removed tool",
    lenderName: lender?.name ?? "Neighbor",
    borrowerName: borrower?.name ?? "Neighbor",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    activity: events.map((e) => ({ type: e.type, status: e.status, at: e.updatedAt })),
  };
}

export const listMyRequests = query({
  args: {},
  returns: v.array(loanView),
  handler: async (ctx) => {
    const viewer = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", viewer._id))
      .order("desc")
      .take(PAGE);
    return await Promise.all(loans.map((loan) => toView(ctx, loan)));
  },
});

export const listIncoming = query({
  args: {},
  returns: v.array(loanView),
  handler: async (ctx) => {
    const viewer = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", viewer._id))
      .order("desc")
      .take(PAGE);
    return await Promise.all(loans.map((loan) => toView(ctx, loan)));
  },
});

export const listAllForAdmin = query({
  args: {},
  returns: v.array(loanView),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(PAGE);
    return await Promise.all(loans.map((loan) => toView(ctx, loan)));
  },
});

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  returns: v.id("loans"),
  handler: async (ctx, args) => {
    const viewer = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.removedAt !== undefined) {
      throw appError("NOT_FOUND", "That tool is no longer listed.");
    }
    if (tool.ownerId === viewer._id) {
      throw appError("INVALID", "You already own this tool.");
    }

    assertDate(args.startDate);
    assertDate(args.endDate);
    const today = utcToday();
    // One day of slack: it can still be "yesterday" for someone west of UTC.
    if (args.startDate < addDays(today, -1)) {
      throw appError("INVALID", "The start date is in the past.");
    }
    if (args.startDate > addDays(today, MAX_DAYS_AHEAD)) {
      throw appError("INVALID", `Please start within ${MAX_DAYS_AHEAD} days.`);
    }
    if (args.endDate < args.startDate) {
      throw appError("INVALID", "The end date is before the start date.");
    }
    if (daysBetween(args.startDate, args.endDate) >= MAX_LOAN_DAYS) {
      throw appError("INVALID", `A loan can be at most ${MAX_LOAN_DAYS} days.`);
    }

    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "requested"))
      .collect();
    if (pending.some((loan) => loan.borrowerId === viewer._id)) {
      throw appError("CONFLICT", "You already have a request waiting for this tool.");
    }
    if ((await openLoans(ctx, tool._id)).some((loan) => overlaps(loan, args, today))) {
      throw appError("CONFLICT", "The tool is already lent out on those dates.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: viewer._id,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "requested",
    });
    await enqueue(ctx, loanId, "loan.requested");
    return loanId;
  },
});

/**
 * Loads a loan for the person allowed to act on it. Anyone else gets the same
 * "not found" as for an id that doesn't exist, so ids can't be probed.
 */
async function requireLoanAs(
  ctx: QueryCtx,
  loanId: Id<"loans">,
  party: "ownerId" | "borrowerId",
  expected: Doc<"loans">["status"],
) {
  const viewer = await requireUser(ctx);
  const loan = await ctx.db.get(loanId);
  if (!loan || loan[party] !== viewer._id) {
    throw appError("NOT_FOUND", "We couldn't find that request.");
  }
  if (loan.status !== expected) {
    throw appError("CONFLICT", `This request is already ${loan.status}.`);
  }
  return loan;
}

export const approve = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    const loan = await requireLoanAs(ctx, loanId, "ownerId", "requested");
    const today = utcToday();
    if (loan.endDate < today) {
      throw appError("CONFLICT", "Those dates have already passed.");
    }
    // Checked again here: another request may have been approved since.
    if ((await openLoans(ctx, loan.toolId)).some((open) => overlaps(open, loan, today))) {
      throw appError("CONFLICT", "The tool is already lent out on those dates.");
    }
    await ctx.db.patch(loanId, { status: "approved" });
    await enqueue(ctx, loanId, "loan.approved");

    // Requests that can no longer be met are declined, so nobody is left waiting.
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) => q.eq("toolId", loan.toolId).eq("status", "requested"))
      .collect();
    for (const other of pending) {
      if (!overlaps(loan, other, today)) continue;
      await ctx.db.patch(other._id, { status: "declined" });
      await enqueue(ctx, other._id, "loan.declined");
    }
    return null;
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    await requireLoanAs(ctx, loanId, "ownerId", "requested");
    await ctx.db.patch(loanId, { status: "declined" });
    await enqueue(ctx, loanId, "loan.declined");
    return null;
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    await requireLoanAs(ctx, loanId, "borrowerId", "requested");
    await ctx.db.patch(loanId, { status: "cancelled" });
    await enqueue(ctx, loanId, "loan.cancelled");
    return null;
  },
});

/** Only the lender can confirm a return: they are the one who has the tool. */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, { loanId }) => {
    await requireLoanAs(ctx, loanId, "ownerId", "approved");
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await enqueue(ctx, loanId, "loan.returned");
    return null;
  },
});
