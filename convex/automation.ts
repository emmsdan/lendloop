import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { daysBetween, utcToday } from "./lib/dates";
import { appError } from "./lib/errors";
import { sign } from "./lib/hmac";
import { eventType } from "./lib/validators";

const MINUTE = 60 * 1000;
/** Waits before attempts 2 to 5. */
const RETRY_DELAYS = [10 * 1000, MINUTE, 5 * MINUTE, 30 * MINUTE];
const MAX_ATTEMPTS = RETRY_DELAYS.length + 1;
const LEASE = 10 * MINUTE;
/** Longer than the longest retry delay, so a waiting retry is never "stuck". */
const PENDING_TIMEOUT = 45 * MINUTE;

type EventType = Doc<"automationEvents">["type"];

/**
 * Records that someone must be told about a loan, in the same transaction as
 * the change itself. If the change rolls back, so does the notification.
 */
export async function enqueue(ctx: MutationCtx, loanId: Id<"loans">, type: EventType) {
  // A loan enters each status at most once, so this key is unique.
  const eventId = await ctx.db.insert("automationEvents", {
    key: `${loanId}:${type}`,
    loanId,
    type,
    status: "pending",
    attempts: 0,
    updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.automation.deliver, { eventId });
}

/** The fields n8n needs to write one email, and no others. */
async function describe(ctx: QueryCtx, loan: Doc<"loans">, type: EventType) {
  const toLender = type === "loan.requested" || type === "loan.cancelled";
  const [recipient, tool] = await Promise.all([
    ctx.db.get(toLender ? loan.ownerId : loan.borrowerId),
    ctx.db.get(loan.toolId),
  ]);
  if (!recipient?.email || !tool) return null;
  return {
    type,
    recipient: { name: recipient.name, email: recipient.email },
    toolName: tool.name,
    startDate: loan.startDate,
    endDate: loan.endDate,
  };
}

// ---------------------------------------------------------------------------
// Convex -> n8n

export const beginAttempt = internalMutation({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event || event.status !== "pending") return null;

    const loan = await ctx.db.get(event.loanId);
    const details = loan && (await describe(ctx, loan, event.type));
    if (!details) {
      await ctx.db.patch(eventId, {
        status: "failed",
        lastError: "The recipient has no verified email address",
        updatedAt: Date.now(),
      });
      return null;
    }
    await ctx.db.patch(eventId, { attempts: event.attempts + 1, updatedAt: Date.now() });
    return { key: event.key, ...details };
  },
});

export const deliver = internalAction({
  args: { eventId: v.id("automationEvents") },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    const event = await ctx.runMutation(internal.automation.beginAttempt, { eventId });
    if (!event) return null;

    const error = await postToN8n(event);
    if (error) {
      console.error(`Delivery of ${event.key} failed: ${error}`);
      await ctx.runMutation(internal.automation.recordFailedAttempt, { eventId, error });
    }
    return null;
  },
});

/** Returns a short reason on failure. Never includes the payload. */
async function postToN8n(event: object): Promise<string | null> {
  const url = process.env.N8N_WEBHOOK_URL;
  const secret = process.env.CONVEX_TO_N8N_SECRET;
  if (!url || !secret) return "N8N_WEBHOOK_URL or CONVEX_TO_N8N_SECRET is not set";

  // The event travels as a string, so n8n verifies the exact bytes we signed.
  const payload = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-LendLoop-Timestamp": timestamp,
        "X-LendLoop-Signature": await sign(secret, timestamp, payload),
      },
      body: JSON.stringify({ payload }),
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok ? null : `n8n answered ${response.status}`;
  } catch (error) {
    return error instanceof Error ? `${error.name}: could not reach n8n` : "Could not reach n8n";
  }
}

export const recordFailedAttempt = internalMutation({
  args: { eventId: v.id("automationEvents"), error: v.string() },
  returns: v.null(),
  handler: async (ctx, { eventId, error }) => {
    const event = await ctx.db.get(eventId);
    // n8n may have taken the event even though its answer never reached us.
    if (!event || event.status !== "pending") return null;

    const delay = RETRY_DELAYS[event.attempts - 1];
    await ctx.db.patch(eventId, {
      status: delay === undefined ? "failed" : "pending",
      lastError: error,
      updatedAt: Date.now(),
    });
    if (delay !== undefined) {
      await ctx.scheduler.runAfter(delay, internal.automation.deliver, { eventId });
    }
    return null;
  },
});

/** Runs on a cron. Picks up events that n8n accepted but never finished. */
export const sweep = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const processing = await ctx.db
      .query("automationEvents")
      .withIndex("by_status_updated", (q) =>
        q.eq("status", "processing").lt("updatedAt", now - LEASE),
      )
      .take(100);
    const pending = await ctx.db
      .query("automationEvents")
      .withIndex("by_status_updated", (q) =>
        q.eq("status", "pending").lt("updatedAt", now - PENDING_TIMEOUT),
      )
      .take(100);

    for (const event of [...processing, ...pending]) {
      // Reminders are fetched by n8n, so its next daily run is their retry.
      const canRetry = event.type !== "loan.overdue" && event.attempts < MAX_ATTEMPTS;
      await ctx.db.patch(event._id, {
        status: canRetry ? "pending" : "failed",
        leaseExpiresAt: undefined,
        lastError: "n8n did not confirm the notification",
        updatedAt: now,
      });
      if (canRetry) {
        await ctx.scheduler.runAfter(0, internal.automation.deliver, { eventId: event._id });
      }
    }
    return null;
  },
});

// ---------------------------------------------------------------------------
// n8n -> Convex (called by http.ts after the signature is checked)

function reminderKey(loanId: Id<"loans">, today: string) {
  return `${loanId}:loan.overdue:${today}`;
}

async function findByKey(ctx: QueryCtx, key: string) {
  return await ctx.db
    .query("automationEvents")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
}

export const listOverdue = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(500);
    const reminders = await Promise.all(
      loans.map(async (loan) => {
        const key = reminderKey(loan._id, today);
        if ((await findByKey(ctx, key))?.status === "sent") return null;
        const details = await describe(ctx, loan, "loan.overdue");
        return details && { key, ...details, daysOverdue: daysBetween(loan.endDate, today) };
      }),
    );
    return reminders.filter((reminder) => reminder !== null);
  },
});

/**
 * n8n must win this claim before it notifies anyone. Convex runs mutations one
 * at a time per row, so of two runs with the same key only one gets `true`.
 */
export const claim = internalMutation({
  args: { key: v.string() },
  returns: v.object({ claimed: v.boolean() }),
  handler: async (ctx, { key }) => {
    const now = Date.now();
    const lease = { status: "processing" as const, leaseExpiresAt: now + LEASE, updatedAt: now };
    const event = await findByKey(ctx, key);

    if (event) {
      const busy = event.status === "processing" && (event.leaseExpiresAt ?? 0) > now;
      if (event.status === "sent" || busy) return { claimed: false };
      await ctx.db.patch(event._id, lease);
      return { claimed: true };
    }

    // The first claim of a reminder creates its row, once the facts check out.
    const today = utcToday();
    const loanId = ctx.db.normalizeId("loans", key.split(":")[0]);
    const loan = loanId && (await ctx.db.get(loanId));
    if (!loan || key !== reminderKey(loan._id, today)) return { claimed: false };
    if (loan.status !== "approved" || loan.endDate >= today) return { claimed: false };
    await ctx.db.insert("automationEvents", {
      key,
      loanId: loan._id,
      type: "loan.overdue",
      attempts: 0,
      ...lease,
    });
    return { claimed: true };
  },
});

/** Safe to repeat: once an event is "sent", nothing moves it again. */
export const complete = internalMutation({
  args: { key: v.string(), status: v.union(v.literal("sent"), v.literal("failed")) },
  returns: v.object({ found: v.boolean() }),
  handler: async (ctx, { key, status }) => {
    const event = await findByKey(ctx, key);
    if (!event) return { found: false };
    if (event.status === "processing" || (event.status === "failed" && status === "sent")) {
      await ctx.db.patch(event._id, {
        status,
        leaseExpiresAt: undefined,
        lastError: status === "failed" ? "n8n could not send the message" : undefined,
        updatedAt: Date.now(),
      });
    }
    return { found: true };
  },
});

// ---------------------------------------------------------------------------
// Admin view of failures

export const listFailedForAdmin = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("automationEvents"),
      type: eventType,
      toolName: v.string(),
      error: v.string(),
      at: v.number(),
      canRetry: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_status_updated", (q) => q.eq("status", "failed"))
      .order("desc")
      .take(50);
    return await Promise.all(
      events.map(async (event) => {
        const loan = await ctx.db.get(event.loanId);
        const tool = loan && (await ctx.db.get(loan.toolId));
        return {
          _id: event._id,
          type: event.type,
          toolName: tool?.name ?? "Removed tool",
          error: event.lastError ?? "Unknown error",
          at: event.updatedAt,
          canRetry: event.type !== "loan.overdue",
        };
      }),
    );
  },
});

export const retryFailed = mutation({
  args: { eventId: v.id("automationEvents") },
  returns: v.null(),
  handler: async (ctx, { eventId }) => {
    await requireAdmin(ctx);
    const event = await ctx.db.get(eventId);
    if (!event || event.status !== "failed" || event.type === "loan.overdue") {
      throw appError("CONFLICT", "That notification can't be retried.");
    }
    await ctx.db.patch(eventId, { status: "pending", attempts: 0, updatedAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.automation.deliver, { eventId });
    return null;
  },
});
