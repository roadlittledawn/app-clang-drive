"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { gql, NoAccessError } from "@/lib/api/graphql";
import { logout, redirectToLogin } from "@/lib/auth/client";

interface Me {
  id: string;
  email: string;
  name: string | null;
  isAdmin: boolean;
}

type State = { kind: "loading" } | { kind: "ok"; me: Me } | { kind: "error"; message: string };

/** Placeholder until the app shell (task 10): shows who's signed in and a sign-out button. */
export function SignedInUser() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const router = useRouter();

  useEffect(() => {
    gql<{ me: Me }>("{ me { id email name isAdmin } }")
      .then((d) => setState({ kind: "ok", me: d.me }))
      .catch((e: unknown) => {
        if (e instanceof NoAccessError) {
          router.replace("/no-access");
          return;
        }
        setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
      });
  }, [router]);

  async function signOut() {
    await logout();
    redirectToLogin(window.location.origin);
  }

  if (state.kind === "loading") return <p>Loading…</p>;
  if (state.kind === "error") return <p role="alert">Something went wrong: {state.message}</p>;
  return (
    <div className="flex flex-col gap-3">
      <p data-testid="signed-in-as">
        Signed in as <strong>{state.me.name ?? state.me.email}</strong>
        {state.me.isAdmin ? " (admin)" : ""}
      </p>
      <button type="button" onClick={signOut} className="w-fit underline underline-offset-4">
        Sign out
      </button>
    </div>
  );
}
