import { appError } from "./errors";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Loans use calendar dates. The server decides "today" in UTC. */
export function utcToday(): string {
  return toDate(Date.now());
}

export function toDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return toDate(Date.parse(date) + days * DAY_MS);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

export function assertDate(value: string): void {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) : NaN;
  // The round trip rejects dates such as 2026-02-31.
  if (Number.isNaN(ms) || toDate(ms) !== value) {
    throw appError("INVALID", "Please choose a valid date.");
  }
}
