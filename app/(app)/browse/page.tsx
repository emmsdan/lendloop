"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { ToolCard, type Tool } from "@/components/tool-card";
import { Empty, Loading, PageHeader } from "@/components/ui";
import { api } from "@/convex/_generated/api";
import { CATEGORIES } from "@/convex/lib/validators";
import { capitalize, localDate } from "@/lib/format";

export default function BrowsePage() {
  const [category, setCategory] = useState<Tool["category"] | "">("");
  const tools = useQuery(api.tools.list, {
    today: localDate(),
    category: category || undefined,
  });

  return (
    <>
      <PageHeader title="Browse tools">
        <label className="flex items-center gap-2 text-sm text-muted">
          Category
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as typeof category)}
            className="field w-auto text-ink"
          >
            <option value="">All</option>
            {CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {capitalize(value)}
              </option>
            ))}
          </select>
        </label>
      </PageHeader>
      {!tools ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>No tools here yet.</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {tools.map((tool) => (
            <ToolCard key={tool._id} tool={tool} />
          ))}
        </ul>
      )}
    </>
  );
}
