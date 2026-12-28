/**
 * HMAC-SHA256 over `${timestamp}.${message}`. The timestamp is part of what is
 * signed, so an old request can't be replayed with a new one.
 */
const encoder = new TextEncoder();
export const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

function importKey(secret: string, usage: "sign" | "verify") {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

export async function sign(secret: string, timestamp: string, message: string): Promise<string> {
  const key = await importKey(secret, "sign");
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${message}`));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verify(
  secret: string,
  timestamp: string | null,
  message: string,
  signature: string | null,
  nowMs = Date.now(),
): Promise<boolean> {
  if (!timestamp || !/^\d{1,12}$/.test(timestamp)) return false;
  if (!signature || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > MAX_CLOCK_SKEW_SECONDS) return false;

  const mac = Uint8Array.from(signature.match(/../g)!, (hex) => parseInt(hex, 16));
  const key = await importKey(secret, "verify");
  // subtle.verify compares in constant time.
  return await crypto.subtle.verify("HMAC", key, mac, encoder.encode(`${timestamp}.${message}`));
}
