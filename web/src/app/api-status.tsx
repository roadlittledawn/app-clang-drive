"use client";

import { useEffect, useState } from "react";
import { gql } from "@/lib/api/graphql";

type State = { kind: "loading" } | { kind: "ok"; message: string } | { kind: "error"; message: string };

/** Walking-skeleton check: calls the API cross-origin with credentials. Replaced by the real home page later. */
export function ApiStatus() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    gql<{ hello: string }>("{ hello }")
      .then((d) => setState({ kind: "ok", message: d.hello }))
      .catch((e: unknown) => setState({ kind: "error", message: e instanceof Error ? e.message : String(e) }));
  }, []);

  if (state.kind === "loading") return <p>Checking the API…</p>;
  if (state.kind === "error") return <p role="alert">API unreachable: {state.message}</p>;
  return <p data-testid="api-greeting">{state.message}</p>;
}
