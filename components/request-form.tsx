"use client";

import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import { localDate } from "@/lib/format";
import { useSubmit } from "@/lib/use-submit";
import { Modal } from "./modal";
import type { Tool } from "./tool-card";
import { ErrorText } from "./ui";

export function RequestForm({ tool, onClose }: { tool: Tool; onClose: () => void }) {
  const request = useMutation(api.loans.request);
  const { busy, error, submit } = useSubmit();
  const [startDate, setStartDate] = useState(localDate());
  const [endDate, setEndDate] = useState(localDate(2));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (await submit(() => request({ toolId: tool._id, startDate, endDate }))) onClose();
  }

  return (
    <Modal title={`Borrow: ${tool.name}`} onClose={onClose}>
      <form onSubmit={onSubmit} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-medium">
            From
            <input
              type="date"
              required
              min={localDate()}
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (endDate < e.target.value) setEndDate(e.target.value);
              }}
              className="field font-normal"
            />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Return by
            <input
              type="date"
              required
              min={startDate}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="field font-normal"
            />
          </label>
        </div>
        <p className="text-sm text-muted">
          {tool.ownerName} will get an email and can approve or decline. Loans can be up to 30 days.
        </p>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn">
            Cancel
          </button>
          <button disabled={busy} className="btn btn-primary">
            Send request
          </button>
        </div>
      </form>
    </Modal>
  );
}
