import type { ReactNode } from "react";
import { Nav } from "@/components/nav";
import { ViewerGate } from "@/components/viewer";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <ViewerGate>
      <Nav />
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </ViewerGate>
  );
}
