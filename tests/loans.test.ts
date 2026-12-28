import { beforeEach, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { day, insertLoan, setup, type World } from "./setup";

let world: World;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  world = await setup();
});

const request = (who: World["borrower"], start: string, end: string) =>
  who.mutation(api.loans.request, { toolId: world.toolId, startDate: start, endDate: end });

test.each([
  ["a malformed date", "2026-2-1", day(2), "valid date"],
  ["an impossible date", "2026-02-31", day(2), "valid date"],
  ["a start in the past", day(-2), day(2), "in the past"],
  ["an end before the start", day(3), day(2), "before the start"],
  ["a loan that is too long", day(1), day(31), "at most 30 days"],
  ["a start too far ahead", day(91), day(92), "within 90 days"],
])("rejects %s", async (_, start, end, message) => {
  await expect(request(world.borrower, start, end)).rejects.toThrow(message);
});

test("rejects borrowing your own tool and asking twice", async () => {
  await expect(request(world.lender, day(1), day(2))).rejects.toThrow("already own");
  await request(world.borrower, day(1), day(2));
  await expect(request(world.borrower, day(5), day(6))).rejects.toThrow("already have a request");
});

test("approving declines overlapping requests and keeps the others", async () => {
  const first = await request(world.borrower, day(1), day(3));
  await request(world.stranger, day(3), day(4));
  await request(world.admin, day(4), day(5));
  await world.lender.mutation(api.loans.approve, { loanId: first });

  const incoming = await world.lender.query(api.loans.listIncoming, {});
  const status = Object.fromEntries(incoming.map((l) => [l.borrowerName, l.status]));
  expect(status).toEqual({ Bode: "approved", Sam: "declined", Ada: "requested" });
  await expect(request(world.stranger, day(2), day(2))).rejects.toThrow("already lent out");
});

test("an overdue tool stays on loan until it is returned", async () => {
  const loanId = await insertLoan(world, day(-5), day(-2));
  const [tool] = await world.borrower.query(api.tools.list, { today: day(0) });
  expect(tool.onLoanUntil).toBe(day(-2));
  expect(await world.t.query(api.tools.listPublic, { today: day(0) })).toEqual([]);
  await expect(request(world.stranger, day(0), day(1))).rejects.toThrow("already lent out");

  await world.lender.mutation(api.loans.markReturned, { loanId });
  await request(world.stranger, day(0), day(1));
});

test("filters by category", async () => {
  const today = day(0);
  expect(await world.borrower.query(api.tools.list, { today, category: "garden" })).toEqual([]);
  expect(await world.borrower.query(api.tools.list, { today, category: "power tools" })).toHaveLength(1);
});

test("removing a tool declines its waiting requests", async () => {
  await request(world.borrower, day(1), day(2));
  await world.lender.mutation(api.tools.remove, { toolId: world.toolId });
  const [loan] = await world.borrower.query(api.loans.listMyRequests, {});
  expect(loan.status).toBe("declined");
});
