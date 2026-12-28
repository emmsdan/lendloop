import { ConvexError } from "convex/values";

type Code = "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "INVALID" | "CONFLICT";

/** An error whose message is safe to show to the person using the app. */
export function appError(code: Code, message: string) {
  return new ConvexError({ code, message });
}
