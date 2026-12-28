"use client";

import { useQuery } from "convex/react";
import { LoanList } from "@/components/loan-list";
import { PageHeader } from "@/components/ui";
import { api } from "@/convex/_generated/api";

export default function IncomingPage() {
  const loans = useQuery(api.loans.listIncoming);
  return (
    <>
      <PageHeader title="Incoming requests" />
      <LoanList loans={loans} view="lender" empty="Nobody has asked for your tools yet." />
    </>
  );
}
