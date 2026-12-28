"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { capitalize, localDate } from "@/lib/format";
import { Empty, Loading } from "./ui";

export function PublicTools() {
  const tools = useQuery(api.tools.listPublic, { today: localDate() });
  return (
    <section aria-labelledby="available">
      <h2 id="available" className="mb-4 text-xl font-semibold">
        Available near you today
      </h2>
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>Nothing is available right now. Sign in to list the first tool.</Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool, index) => (
            // The public list has no ids on purpose, so the position is the key.
            <li key={index} className="card flex items-baseline justify-between gap-3">
              <span className="min-w-0 font-medium break-words">{tool.name}</span>
              <span className="shrink-0 text-sm text-muted">{capitalize(tool.category)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
