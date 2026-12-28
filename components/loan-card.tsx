"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { capitalize, formatRange, localDate, timeAgo } from "@/lib/format";
import { useSubmit } from "@/lib/use-submit";
import { ErrorText } from "./ui";

export type Loan = FunctionReturnType<typeof api.loans.listIncoming>[number];
type Activity = Loan["activity"][number];

const STATUS_STYLE: Record<Loan["status"], string> = {
  requested: "bg-sun-soft text-sun",
  approved: "bg-leaf-soft text-leaf-dark",
  declined: "bg-brick-soft text-brick",
  cancelled: "bg-paper text-muted",
  returned: "bg-paper text-muted",
};

const ACTIVITY_NAME: Record<Activity["type"], string> = {
  "loan.requested": "Request email",
  "loan.approved": "Approval email",
  "loan.declined": "Decline email",
  "loan.cancelled": "Cancellation email",
  "loan.returned": "Return email",
  "loan.overdue": "Reminder",
};

function describe({ type, status, at }: Activity) {
  const name = ACTIVITY_NAME[type];
  if (status === "sent") return `${name} sent ${timeAgo(at)}`;
  if (status === "failed") return `${name} could not be sent`;
  return `${name} is being sent`;
}

type Props = { loan: Loan; view: "lender" | "borrower" | "admin" };

export function LoanCard({ loan, view }: Props) {
  const overdue = loan.status === "approved" && loan.endDate < localDate();
  const people = {
    lender: `Requested by ${loan.borrowerName}`,
    borrower: `Lent by ${loan.lenderName}`,
    admin: `${loan.lenderName} to ${loan.borrowerName}`,
  }[view];

  return (
    <li className="card grid gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold break-words">{loan.toolName}</h2>
          <p className="text-sm text-muted">
            {people}, {formatRange(loan.startDate, loan.endDate)}
          </p>
        </div>
        <span
          className={`badge shrink-0 ${overdue ? "bg-brick-soft text-brick" : STATUS_STYLE[loan.status]}`}
        >
          {overdue ? "Overdue" : capitalize(loan.status)}
        </span>
      </div>
      {loan.activity.length > 0 && (
        <ul aria-label="Automation activity" className="text-sm text-muted">
          {loan.activity.map((item) => (
            <li key={`${item.type}-${item.at}`} className={item.status === "failed" ? "text-brick" : ""}>
              {describe(item)}
            </li>
          ))}
        </ul>
      )}
      {view !== "admin" && <Actions loan={loan} view={view} />}
    </li>
  );
}

function Actions({ loan, view }: Props) {
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const cancel = useMutation(api.loans.cancel);
  const markReturned = useMutation(api.loans.markReturned);
  const { busy, error, submit } = useSubmit();

  const button = (label: string, mutate: typeof approve, style = "") => (
    <button
      className={`btn ${style}`}
      disabled={busy}
      onClick={() => submit(() => mutate({ loanId: loan._id }))}
    >
      {label}
    </button>
  );

  const waiting = loan.status === "requested";
  const buttons =
    view === "borrower"
      ? waiting && button("Cancel request", cancel)
      : waiting
        ? [button("Approve", approve, "btn-primary"), button("Decline", decline)]
        : loan.status === "approved" && button("Mark as returned", markReturned);

  if (!buttons) return null;
  return (
    <div className="grid gap-2">
      <div className="flex gap-2">
        {Array.isArray(buttons) ? buttons.map((b, i) => <span key={i}>{b}</span>) : buttons}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
