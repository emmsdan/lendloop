"use client";

import { useMutation } from "convex/react";
import type { FormEvent } from "react";
import { api } from "@/convex/_generated/api";
import { CATEGORIES, CONDITIONS } from "@/convex/lib/validators";
import { capitalize } from "@/lib/format";
import { useSubmit } from "@/lib/use-submit";
import { Modal } from "./modal";
import type { Tool } from "./tool-card";
import { ErrorText } from "./ui";

/** Lists a new tool, or edits `tool` when it is given. */
export function ToolForm({ tool, onClose }: { tool?: Tool; onClose: () => void }) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const { busy, error, submit } = useSubmit();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = {
      name: String(form.get("name")),
      category: String(form.get("category")) as Tool["category"],
      condition: String(form.get("condition")) as Tool["condition"],
      description: String(form.get("description")),
    };
    const saved = await submit(() =>
      tool ? update({ toolId: tool._id, ...fields }) : create(fields),
    );
    if (saved) onClose();
  }

  return (
    <Modal title={tool ? "Edit listing" : "List a tool"} onClose={onClose}>
      <form onSubmit={onSubmit} className="grid gap-4">
        <label className="grid gap-1 text-sm font-medium">
          Name
          <input
            name="name"
            required
            minLength={2}
            maxLength={80}
            defaultValue={tool?.name}
            className="field font-normal"
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-medium">
            Category
            <select name="category" defaultValue={tool?.category} className="field font-normal">
              {CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {capitalize(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Condition
            <select
              name="condition"
              defaultValue={tool?.condition ?? "good"}
              className="field font-normal"
            >
              {CONDITIONS.map((value) => (
                <option key={value} value={value}>
                  {capitalize(value)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="grid gap-1 text-sm font-medium">
          Short description
          <textarea
            name="description"
            rows={3}
            maxLength={500}
            defaultValue={tool?.description}
            className="field font-normal"
          />
          <span className="text-xs font-normal text-muted">
            Neighbors will see this. Leave out your address and phone number.
          </span>
        </label>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn">
            Cancel
          </button>
          <button disabled={busy} className="btn btn-primary">
            {tool ? "Save changes" : "List tool"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
