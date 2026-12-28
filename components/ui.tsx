import type { ReactNode } from "react";

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-line px-4 py-12 text-center text-muted">
      {children}
    </p>
  );
}

export function Loading() {
  return (
    <p role="status" className="py-12 text-center text-muted">
      Loading…
    </p>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="text-sm text-brick">
      {children}
    </p>
  );
}

export function TrustedBadge() {
  return <span className="badge bg-leaf-soft text-leaf-dark">Trusted Lender</span>;
}
