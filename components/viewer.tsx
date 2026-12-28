"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import { Loading } from "./ui";

type Viewer = NonNullable<FunctionReturnType<typeof api.users.me>>;
const ViewerContext = createContext<Viewer | null>(null);

export function useViewer(): Viewer {
  const viewer = useContext(ViewerContext);
  if (!viewer) throw new Error("useViewer must be used inside ViewerGate");
  return viewer;
}

/** Shows its children once Convex has accepted the token and knows the user. */
export function ViewerGate({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const ensure = useMutation(api.users.ensure);
  const viewer = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (isAuthenticated) ensure().catch(() => setFailed(true));
  }, [isAuthenticated, ensure]);

  if (viewer) return <ViewerContext value={viewer}>{children}</ViewerContext>;
  if (failed || (!isLoading && !isAuthenticated)) {
    return (
      <p role="alert" className="py-12 text-center text-muted">
        We couldn’t sign you in to LendLoop. Please reload the page. If you are setting the app up,
        check the Clerk and Convex step in the README.
      </p>
    );
  }
  return <Loading />;
}
