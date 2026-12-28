import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { addDays, utcToday } from "./lib/dates";

/**
 * The app won't create a loan in the past, so this moves the newest approved
 * loan there to try the reminders. Internal: it can only be run by an operator.
 * npx convex run demo:makeOverdue
 */
export const makeOverdue = internalMutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const loan = await ctx.db
      .query("loans")
      .order("desc")
      .filter((q) => q.eq(q.field("status"), "approved"))
      .first();
    if (!loan) return "There is no approved loan. Approve a request first.";
    const today = utcToday();
    await ctx.db.patch(loan._id, { startDate: addDays(today, -5), endDate: addDays(today, -2) });
    return "The newest approved loan is now 2 days overdue.";
  },
});
