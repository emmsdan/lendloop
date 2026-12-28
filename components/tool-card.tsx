"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { capitalize, formatDate, localDate } from "@/lib/format";
import { useSubmit } from "@/lib/use-submit";
import { Modal } from "./modal";
import { RequestForm } from "./request-form";
import { ToolForm } from "./tool-form";
import { ErrorText, TrustedBadge } from "./ui";
import { useViewer } from "./viewer";

export type Tool = FunctionReturnType<typeof api.tools.list>[number];

function Availability({ onLoanUntil }: Pick<Tool, "onLoanUntil">) {
  if (!onLoanUntil) return <span className="badge bg-leaf-soft text-leaf-dark">Available</span>;
  const overdue = onLoanUntil < localDate();
  return (
    <span className={`badge ${overdue ? "bg-brick-soft text-brick" : "bg-sun-soft text-sun"}`}>
      {overdue ? "On loan, overdue" : `On loan until ${formatDate(onLoanUntil)}`}
    </span>
  );
}

export function ToolCard({ tool }: { tool: Tool }) {
  const { role } = useViewer();
  const [open, setOpen] = useState<"request" | "edit" | "remove" | null>(null);
  const close = () => setOpen(null);

  return (
    <li className="card flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold break-words">{tool.name}</h2>
          <p className="text-sm text-muted">
            {capitalize(tool.category)}, {tool.condition}
          </p>
        </div>
        <div className="shrink-0">
          <Availability onLoanUntil={tool.onLoanUntil} />
        </div>
      </div>
      {tool.description && <p className="text-sm break-words">{tool.description}</p>}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
          {tool.isMine ? "Yours" : tool.ownerName}
          {tool.trustedLender && <TrustedBadge />}
        </p>
        <div className="flex gap-2">
          {(tool.isMine || role === "admin") && (
            <button className="btn btn-danger" onClick={() => setOpen("remove")}>
              Remove
            </button>
          )}
          {tool.isMine ? (
            <button className="btn" onClick={() => setOpen("edit")}>
              Edit
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => setOpen("request")}>
              Request
            </button>
          )}
        </div>
      </div>
      {open === "request" && <RequestForm tool={tool} onClose={close} />}
      {open === "edit" && <ToolForm tool={tool} onClose={close} />}
      {open === "remove" && <RemoveDialog tool={tool} onClose={close} />}
    </li>
  );
}

function RemoveDialog({ tool, onClose }: { tool: Tool; onClose: () => void }) {
  const remove = useMutation(api.tools.remove);
  const { busy, error, submit } = useSubmit();
  return (
    <Modal title={`Remove ${tool.name}?`} onClose={onClose}>
      <p className="mb-4 text-sm text-muted">
        It will no longer be listed, and waiting requests for it will be declined.
      </p>
      <ErrorText>{error}</ErrorText>
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn" onClick={onClose}>
          Keep it
        </button>
        <button
          className="btn btn-danger"
          disabled={busy}
          onClick={async () => {
            if (await submit(() => remove({ toolId: tool._id }))) onClose();
          }}
        >
          Remove
        </button>
      </div>
    </Modal>
  );
}
