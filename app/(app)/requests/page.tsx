"use client";

import { useQuery } from "convex/react";
import { LoanList } from "@/components/loan-list";
import { PageHeader } from "@/components/ui";
import { api } from "@/convex/_generated/api";

export default function RequestsPage() {
  const loans = useQuery(api.loans.listMyRequests);
  return (
    <>
      <PageHeader title="My requests" />
      <LoanList loans={loans} view="borrower" empty="You haven’t asked to borrow anything yet." />
    </>
  );
}
