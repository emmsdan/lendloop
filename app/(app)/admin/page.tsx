"use client";

import { useMutation, useQuery } from "convex/react";
import type { ReactNode } from "react";
import { LoanList } from "@/components/loan-list";
import { Empty, ErrorText, Loading, PageHeader, TrustedBadge } from "@/components/ui";
import { useViewer } from "@/components/viewer";
import { api } from "@/convex/_generated/api";
import { capitalize, timeAgo } from "@/lib/format";
import { useSubmit } from "@/lib/use-submit";

export default function AdminPage() {
  // Convex refuses these queries for anyone else. This only avoids the error.
  const { role } = useViewer();
  if (role !== "admin") return <Empty>This page is for admins.</Empty>;
  return (
    <>
      <PageHeader title="Admin" />
      <div className="grid gap-10">
        <FailedNotifications />
        <Neighbors />
        <AllLoans />
      </div>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function FailedNotifications() {
  const failures = useQuery(api.automation.listFailedForAdmin);
  const retry = useMutation(api.automation.retryFailed);
  const { busy, error, submit } = useSubmit();
  if (!failures?.length) return null;
  return (
    <Section title="Notifications that failed">
      <ErrorText>{error}</ErrorText>
      <ul className="grid gap-2">
        {failures.map((failure) => (
          <li key={failure._id} className="card flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              <p className="font-medium">
                {failure.toolName}: {failure.type.replace("loan.", "")}
              </p>
              <p className="text-muted">
                {failure.error}, {timeAgo(failure.at)}
              </p>
            </div>
            {failure.canRetry ? (
              <button
                className="btn"
                disabled={busy}
                onClick={() => submit(() => retry({ eventId: failure._id }))}
              >
                Try again
              </button>
            ) : (
              <span className="text-sm text-muted">Tried again at the next daily run</span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Neighbors() {
  const users = useQuery(api.users.listForAdmin);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { busy, error, submit } = useSubmit();
  return (
    <Section title="Neighbors">
      <ErrorText>{error}</ErrorText>
      {!users ? (
        <Loading />
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {users.map((user) => (
            <li key={user._id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="font-medium">{user.name}</span>
              {user.role === "admin" && (
                <span className="text-sm text-muted">{capitalize(user.role)}</span>
              )}
              {user.trustedLender && <TrustedBadge />}
              <button
                className="btn ml-auto"
                disabled={busy}
                onClick={() =>
                  submit(() => setTrusted({ userId: user._id, trusted: !user.trustedLender }))
                }
              >
                {user.trustedLender ? "Remove trust" : "Mark as trusted"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function AllLoans() {
  const loans = useQuery(api.loans.listAllForAdmin);
  return (
    <Section title="All loans">
      <LoanList loans={loans} view="admin" empty="There are no loans yet." />
    </Section>
  );
}
