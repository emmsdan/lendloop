"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { ToolCard } from "@/components/tool-card";
import { ToolForm } from "@/components/tool-form";
import { Empty, Loading, PageHeader } from "@/components/ui";
import { api } from "@/convex/_generated/api";
import { localDate } from "@/lib/format";

export default function ListingsPage() {
  const tools = useQuery(api.tools.listMine, { today: localDate() });
  const [adding, setAdding] = useState(false);

  return (
    <>
      <PageHeader title="My listings">
        <button className="btn btn-primary" onClick={() => setAdding(true)}>
          List a tool
        </button>
      </PageHeader>
      {!tools ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>You haven’t listed anything yet. What could a neighbor use?</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {tools.map((tool) => (
            <ToolCard key={tool._id} tool={tool} />
          ))}
        </ul>
      )}
      {adding && <ToolForm onClose={() => setAdding(false)} />}
    </>
  );
}
