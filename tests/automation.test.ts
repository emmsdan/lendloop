import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { sign, verify } from "../convex/lib/hmac";
import { day, insertLoan, setup, type World } from "./setup";

const OUT = "convex-to-n8n-test-secret";
const IN = "n8n-to-convex-test-secret";
let world: World;
let n8n: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.test/webhook/lendloop-events");
  vi.stubEnv("CONVEX_TO_N8N_SECRET", OUT);
  vi.stubEnv("N8N_TO_CONVEX_SECRET", IN);
  n8n = vi.fn(async () => new Response(null, { status: 202 }));
  vi.stubGlobal("fetch", n8n);
  vi.spyOn(console, "error").mockImplementation(() => {});
  world = await setup();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const request = () =>
  world.borrower.mutation(api.loans.request, {
    toolId: world.toolId,
    startDate: day(1),
    endDate: day(3),
  });
const settle = () => world.t.finishAllScheduledFunctions(vi.runAllTimers);
const events = () => world.t.run((ctx) => ctx.db.query("automationEvents").collect());

/** Calls an HTTP endpoint the way n8n does. */
async function call(
  method: "GET" | "POST",
  path: string,
  body?: object,
  { secret = IN, age = 0, signedPath = path } = {},
) {
  const text = body ? JSON.stringify(body) : "";
  const timestamp = String(Math.floor(Date.now() / 1000) - age);
  return await world.t.fetch(path, {
    method,
    headers: {
      "X-LendLoop-Timestamp": timestamp,
      "X-LendLoop-Signature": await sign(secret, timestamp, `${method} ${signedPath}.${text}`),
    },
    ...(body && { body: text }),
  });
}
const claim = async (key: string) =>
  (await (await call("POST", "/automation/claim", { key })).json()).claimed;
const complete = (key: string, status: string) =>
  call("POST", "/automation/complete", { key, status });

describe("Convex to n8n", () => {
  test("sends a signed event with only the fields the email needs", async () => {
    await request();
    await settle();
    expect(n8n).toHaveBeenCalledTimes(1);
    const [, init] = n8n.mock.calls[0];
    const { payload } = JSON.parse(init.body);
    expect(
      await verify(OUT, init.headers["X-LendLoop-Timestamp"], payload, init.headers["X-LendLoop-Signature"]),
    ).toBe(true);
    expect(JSON.parse(payload)).toEqual({
      key: expect.stringContaining("loan.requested"),
      type: "loan.requested",
      recipient: { name: "Lena", email: "lena@example.com" },
      toolName: "Cordless drill",
      startDate: day(1),
      endDate: day(3),
    });
  });

  test("tells the borrower about a decision", async () => {
    const loanId = await request();
    await world.lender.mutation(api.loans.approve, { loanId });
    await settle();
    const sent = n8n.mock.calls.map(([, init]) => JSON.parse(JSON.parse(init.body).payload));
    const approval = sent.find((event) => event.type === "loan.approved");
    expect(approval.recipient.email).toBe("bode@example.com");
  });

  test("retries five times, then shows the failure to an admin, who can retry", async () => {
    n8n.mockImplementation(async () => new Response(null, { status: 503 }));
    await request();
    await settle();
    expect(n8n).toHaveBeenCalledTimes(5);
    const [failure] = await world.admin.query(api.automation.listFailedForAdmin, {});
    expect(failure).toMatchObject({ error: "n8n answered 503", canRetry: true });

    n8n.mockImplementation(async () => new Response(null, { status: 202 }));
    await world.admin.mutation(api.automation.retryFailed, { eventId: failure._id });
    await settle();
    expect(n8n).toHaveBeenCalledTimes(6);
  });

  test("redelivers an event that n8n took but never finished", async () => {
    await request();
    await settle();
    const [{ key }] = await events();
    expect(await claim(key)).toBe(true);
    vi.setSystemTime(Date.now() + 11 * 60 * 1000);
    await world.t.mutation(internal.automation.sweep, {});
    await settle();
    expect(n8n).toHaveBeenCalledTimes(2);
    expect(await claim(key)).toBe(true);
  });
});

describe("n8n to Convex", () => {
  test("rejects missing, wrong, old and misdirected signatures", async () => {
    const path = "/automation/overdue";
    expect((await world.t.fetch(path)).status).toBe(401);
    expect((await call("GET", path, undefined, { secret: OUT })).status).toBe(401);
    expect((await call("GET", path, undefined, { age: 301 })).status).toBe(401);
    expect((await call("GET", path, undefined, { signedPath: "/automation/claim" })).status).toBe(401);
    expect((await call("GET", path)).status).toBe(200);
  });

  test("rejects a body changed after signing", async () => {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = await sign(IN, timestamp, `POST /automation/claim.{"key":"a"}`);
    const response = await world.t.fetch("/automation/claim", {
      method: "POST",
      headers: { "X-LendLoop-Timestamp": timestamp, "X-LendLoop-Signature": signature },
      body: `{"key":"b"}`,
    });
    expect(response.status).toBe(401);
  });

  test("rejects bodies it doesn't understand", async () => {
    expect((await call("POST", "/automation/claim", {})).status).toBe(400);
    expect((await call("POST", "/automation/complete", { key: "x", status: "ok" })).status).toBe(400);
    expect((await complete("unknown", "sent")).status).toBe(404);
  });

  test("an event can be claimed once, and stays sent", async () => {
    await request();
    await settle();
    const [{ key }] = await events();
    expect(await claim(key)).toBe(true);
    expect(await claim(key)).toBe(false);
    await complete(key, "sent");
    await complete(key, "sent");
    await complete(key, "failed");
    expect(await claim(key)).toBe(false);
    expect((await events()).map((e) => e.status)).toEqual(["sent"]);
  });
});

describe("overdue reminders", () => {
  const overdue = async () => await (await call("GET", "/automation/overdue")).json();

  test("reminds once a day until the tool is back", async () => {
    const loanId = await insertLoan(world, day(-5), day(-2));
    const [reminder] = await overdue();
    expect(reminder).toEqual({
      key: `${loanId}:loan.overdue:${day(0)}`,
      type: "loan.overdue",
      recipient: { name: "Bode", email: "bode@example.com" },
      toolName: "Cordless drill",
      startDate: day(-5),
      endDate: day(-2),
      daysOverdue: 2,
    });
    expect(await claim(reminder.key)).toBe(true);
    expect(await claim(reminder.key)).toBe(false);
    await complete(reminder.key, "sent");
    expect(await overdue()).toEqual([]);
    const [loan] = await world.borrower.query(api.loans.listMyRequests, {});
    expect(loan.activity).toMatchObject([{ type: "loan.overdue", status: "sent" }]);

    vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
    expect(await overdue()).toHaveLength(1);
    await world.lender.mutation(api.loans.markReturned, { loanId });
    expect(await overdue()).toEqual([]);
  });

  test("a loan due today is not overdue", async () => {
    const loanId = await insertLoan(world, day(-1), day(0));
    expect(await overdue()).toEqual([]);
    expect(await claim(`${loanId}:loan.overdue:${day(0)}`)).toBe(false);
  });

  test("a made-up key can't create a reminder", async () => {
    const loanId = await insertLoan(world, day(-5), day(-2));
    expect(await claim("nonsense")).toBe(false);
    expect(await claim(`${loanId}:loan.overdue:${day(-1)}`)).toBe(false);
    expect(await events()).toEqual([]);
  });

  test("a failed reminder can be tried again the same day", async () => {
    await insertLoan(world, day(-5), day(-2));
    const [{ key }] = await overdue();
    await claim(key);
    await complete(key, "failed");
    expect(await overdue()).toHaveLength(1);
    expect(await claim(key)).toBe(true);
    expect(await events()).toHaveLength(1);
  });
});
