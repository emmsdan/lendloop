import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  category,
  condition,
  eventStatus,
  eventType,
  loanStatus,
  role,
} from "./lib/validators";

export default defineSchema({
  users: defineTable({
    /** Issuer + subject from the verified token. The only link to Clerk. */
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    role,
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    /** Soft delete, so loan history keeps a valid reference. */
    removedAt: v.optional(v.number()),
  })
    .index("by_removed", ["removedAt"])
    .index("by_removed_category", ["removedAt", "category"])
    .index("by_owner", ["ownerId", "removedAt"]),

  loans: defineTable({
    toolId: v.id("tools"),
    /** Copied from the tool so "incoming requests" needs one index lookup. */
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    /** Calendar dates, YYYY-MM-DD, both inclusive. They sort as strings. */
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  /**
   * Outbox and audit trail for everything n8n does. `key` is the idempotency
   * key: one row per notification that should exist, however often it is tried.
   */
  automationEvents: defineTable({
    key: v.string(),
    loanId: v.id("loans"),
    type: eventType,
    status: eventStatus,
    /** Delivery attempts from Convex to n8n (always 0 for reminders). */
    attempts: v.number(),
    /** While processing: when another run may take the event over. */
    leaseExpiresAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loanId"])
    .index("by_status_updated", ["status", "updatedAt"]),
});
