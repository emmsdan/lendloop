import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction, type ActionCtx } from "./_generated/server";
import { utcToday } from "./lib/dates";
import { verify } from "./lib/hmac";

const http = httpRouter();
const MAX_BODY = 2_000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/**
 * Runs the handler only for requests n8n signed. The method and path are part
 * of the signature, so a signature for one endpoint is useless on another.
 */
function signed(handler: (ctx: ActionCtx, body: string) => Promise<Response>) {
  return httpAction(async (ctx, request) => {
    const secret = process.env.N8N_TO_CONVEX_SECRET;
    if (!secret) {
      console.error("N8N_TO_CONVEX_SECRET is not set");
      return json({ error: "Not configured" }, 500);
    }
    const body = await request.text();
    if (body.length > MAX_BODY) return json({ error: "Too large" }, 413);

    const { pathname } = new URL(request.url);
    const valid = await verify(
      secret,
      request.headers.get("X-LendLoop-Timestamp"),
      `${request.method} ${pathname}.${body}`,
      request.headers.get("X-LendLoop-Signature"),
    );
    return valid ? await handler(ctx, body) : json({ error: "Invalid signature" }, 401);
  });
}

function parse(body: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(body);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

http.route({
  path: "/automation/overdue",
  method: "GET",
  handler: signed(async (ctx) =>
    json(await ctx.runQuery(internal.automation.listOverdue, { today: utcToday() })),
  ),
});

http.route({
  path: "/automation/claim",
  method: "POST",
  handler: signed(async (ctx, body) => {
    const { key } = parse(body);
    if (typeof key !== "string") return json({ error: "key is required" }, 400);
    return json(await ctx.runMutation(internal.automation.claim, { key }));
  }),
});

http.route({
  path: "/automation/complete",
  method: "POST",
  handler: signed(async (ctx, body) => {
    const { key, status } = parse(body);
    if (typeof key !== "string" || (status !== "sent" && status !== "failed")) {
      return json({ error: "key and status are required" }, 400);
    }
    const result = await ctx.runMutation(internal.automation.complete, { key, status });
    return result.found ? json({ ok: true }) : json({ error: "Unknown key" }, 404);
  }),
});

export default http;
