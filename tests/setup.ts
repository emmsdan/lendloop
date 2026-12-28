import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { addDays, utcToday } from "../convex/lib/dates";

const modules = import.meta.glob("../convex/**/*.*s");

export const day = (offset: number) => addDays(utcToday(), offset);

export const drill = {
  name: "Cordless drill",
  category: "power tools" as const,
  condition: "good" as const,
  description: "18V, two batteries",
};

/** Three neighbors and an admin, all signed in once. */
export async function setup() {
  const t = convexTest(schema, modules);
  const signIn = async (name: string) => {
    const session = t.withIdentity({
      subject: name.toLowerCase(),
      issuer: "https://clerk.test",
      name: `${name} Surname`,
      givenName: name,
      email: `${name.toLowerCase()}@example.com`,
      emailVerified: true,
    });
    await session.mutation(api.users.ensure, {});
    return session;
  };
  const lender = await signIn("Lena");
  const borrower = await signIn("Bode");
  const stranger = await signIn("Sam");
  const admin = await signIn("Ada");
  await t.run(async (ctx) => {
    const row = (await ctx.db.query("users").collect()).find((u) => u.name === "Ada")!;
    await ctx.db.patch(row._id, { role: "admin" });
  });
  const toolId = await lender.mutation(api.tools.create, drill);
  return { t, lender, borrower, stranger, admin, toolId };
}

export type World = Awaited<ReturnType<typeof setup>>;

/** Puts a loan straight into the database, e.g. one that is already overdue. */
export async function insertLoan(world: World, startDate: string, endDate: string) {
  return await world.t.run(async (ctx): Promise<Id<"loans">> => {
    const users = await ctx.db.query("users").collect();
    const id = (name: string) => users.find((u) => u.name === name)!._id;
    return await ctx.db.insert("loans", {
      toolId: world.toolId,
      ownerId: id("Lena"),
      borrowerId: id("Bode"),
      startDate,
      endDate,
      status: "approved",
    });
  });
}
