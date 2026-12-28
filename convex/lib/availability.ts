import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** Loans that hold the tool: approved and not yet returned. */
export async function openLoans(ctx: QueryCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
}

/** The loan that has the tool out today, including one that is overdue. */
export function currentLoan(loans: Doc<"loans">[], today: string) {
  return loans.find((loan) => loan.startDate <= today) ?? null;
}

/** An overdue loan still holds the tool today, whatever its end date says. */
export function overlaps(
  loan: Pick<Doc<"loans">, "startDate" | "endDate">,
  range: { startDate: string; endDate: string },
  today: string,
): boolean {
  const heldUntil = loan.endDate < today ? today : loan.endDate;
  return loan.startDate <= range.endDate && range.startDate <= heldUntil;
}
