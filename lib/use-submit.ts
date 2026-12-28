"use client";

import { ConvexError } from "convex/values";
import { useState } from "react";

/** Runs a mutation once at a time and keeps a message fit to show if it fails. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(action: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (cause) {
      const known = cause instanceof ConvexError ? (cause.data as { message?: string }) : null;
      setError(known?.message ?? "Something went wrong. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, submit };
}
