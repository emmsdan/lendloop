import { beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { day, drill, setup, type World } from "./setup";

let world: World;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  world = await setup();
});

const request = () =>
  world.borrower.mutation(api.loans.request, {
    toolId: world.toolId,
    startDate: day(1),
    endDate: day(3),
  });

describe("signed out", () => {
  test("sees only names and categories", async () => {
    expect(await world.t.query(api.tools.listPublic, { today: day(0) })).toEqual([
      { name: drill.name, category: drill.category },
    ]);
  });

  test("can't use anything else", async () => {
    const { t, toolId } = world;
    const calls = [
      () => t.query(api.tools.list, { today: day(0) }),
      () => t.query(api.loans.listIncoming, {}),
      () => t.query(api.loans.listAllForAdmin, {}),
      () => t.mutation(api.tools.create, drill),
      () => t.mutation(api.tools.remove, { toolId }),
      () => t.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) }),
      () => t.mutation(api.users.ensure, {}),
    ];
    for (const call of calls) await expect(call()).rejects.toThrow("Please sign in first");
  });
});

describe("listings", () => {
  test("only the owner can edit, not even an admin", async () => {
    const args = { toolId: world.toolId, ...drill, name: "Hijacked" };
    await expect(world.stranger.mutation(api.tools.update, args)).rejects.toThrow("your own");
    await expect(world.admin.mutation(api.tools.update, args)).rejects.toThrow("your own");
    await world.lender.mutation(api.tools.update, { ...args, name: "Hammer drill" });
    const [tool] = await world.lender.query(api.tools.listMine, { today: day(0) });
    expect(tool.name).toBe("Hammer drill");
  });

  test("owner or admin can remove, a stranger can't", async () => {
    const { toolId } = world;
    await expect(world.stranger.mutation(api.tools.remove, { toolId })).rejects.toThrow("your own");
    await world.admin.mutation(api.tools.remove, { toolId });
    expect(await world.lender.query(api.tools.list, { today: day(0) })).toEqual([]);
  });

  test("an owner can't remove a tool that is lent out", async () => {
    const loanId = await request();
    await world.lender.mutation(api.loans.approve, { loanId });
    await expect(
      world.lender.mutation(api.tools.remove, { toolId: world.toolId }),
    ).rejects.toThrow("Mark the open loan");
  });
});

describe("loans", () => {
  test("only the lender can approve, decline or mark returned", async () => {
    const loanId = await request();
    for (const other of [world.borrower, world.stranger, world.admin]) {
      await expect(other.mutation(api.loans.approve, { loanId })).rejects.toThrow("couldn't find");
      await expect(other.mutation(api.loans.decline, { loanId })).rejects.toThrow("couldn't find");
    }
    await world.lender.mutation(api.loans.approve, { loanId });
    await expect(world.borrower.mutation(api.loans.markReturned, { loanId })).rejects.toThrow(
      "couldn't find",
    );
    await world.lender.mutation(api.loans.markReturned, { loanId });
    const [loan] = await world.borrower.query(api.loans.listMyRequests, {});
    expect(loan.status).toBe("returned");
  });

  test("only the borrower can cancel", async () => {
    const loanId = await request();
    await expect(world.lender.mutation(api.loans.cancel, { loanId })).rejects.toThrow(
      "couldn't find",
    );
    await world.borrower.mutation(api.loans.cancel, { loanId });
    await expect(world.lender.mutation(api.loans.approve, { loanId })).rejects.toThrow(
      "already cancelled",
    );
  });

  test("each view shows only the caller's side", async () => {
    await request();
    expect(await world.lender.query(api.loans.listIncoming, {})).toHaveLength(1);
    expect(await world.lender.query(api.loans.listMyRequests, {})).toHaveLength(0);
    expect(await world.borrower.query(api.loans.listMyRequests, {})).toHaveLength(1);
    expect(await world.stranger.query(api.loans.listIncoming, {})).toHaveLength(0);
  });
});

describe("admin", () => {
  test("users can't reach admin functions or raise their own role", async () => {
    const { lender } = world;
    await expect(lender.query(api.loans.listAllForAdmin, {})).rejects.toThrow("Only admins");
    await expect(lender.query(api.users.listForAdmin, {})).rejects.toThrow("Only admins");
    await expect(lender.query(api.automation.listFailedForAdmin, {})).rejects.toThrow("Only admins");
    const [target] = await world.admin.query(api.users.listForAdmin, {});
    await expect(
      lender.mutation(api.users.setTrustedLender, { userId: target._id, trusted: true }),
    ).rejects.toThrow("Only admins");
    await lender.mutation(api.users.ensure, {});
    expect((await lender.query(api.users.me, {}))?.role).toBe("user");
  });

  test("can mark a trusted lender and see all loans", async () => {
    await request();
    const users = await world.admin.query(api.users.listForAdmin, {});
    const lena = users.find((u) => u.name === "Lena")!;
    await world.admin.mutation(api.users.setTrustedLender, { userId: lena._id, trusted: true });
    const [tool] = await world.borrower.query(api.tools.list, { today: day(0) });
    expect(tool.trustedLender).toBe(true);
    expect(await world.admin.query(api.loans.listAllForAdmin, {})).toHaveLength(1);
  });

  test("the first admin is set by an operator", async () => {
    await world.t.mutation(internal.users.setRole, { email: "sam@example.com", role: "admin" });
    expect((await world.stranger.query(api.users.me, {}))?.role).toBe("admin");
  });
});

test("no response contains an email address", async () => {
  await request();
  const responses = await Promise.all([
    world.borrower.query(api.tools.list, { today: day(0) }),
    world.lender.query(api.loans.listIncoming, {}),
    world.admin.query(api.loans.listAllForAdmin, {}),
    world.admin.query(api.users.listForAdmin, {}),
    world.lender.query(api.users.me, {}),
  ]);
  expect(JSON.stringify(responses)).not.toContain("@");
});
