import type { ReactNode } from "react";
import { LoanCard, type Loan } from "./loan-card";
import { Empty, Loading } from "./ui";

export function LoanList(props: {
  loans: Loan[] | undefined;
  view: "lender" | "borrower" | "admin";
  empty: ReactNode;
}) {
  if (!props.loans) return <Loading />;
  if (props.loans.length === 0) return <Empty>{props.empty}</Empty>;
  return (
    <ul className="grid gap-3">
      {props.loans.map((loan) => (
        <LoanCard key={loan._id} loan={loan} view={props.view} />
      ))}
    </ul>
  );
}
