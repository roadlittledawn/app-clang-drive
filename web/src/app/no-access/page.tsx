import { authBaseUrl } from "@/lib/auth/settings";
import { Wordmark } from "@/components/brand/wordmark";

export const metadata = { title: "No access · Clang Drive" };

/** Shown when someone is signed in to clang-auth but has no grant for Clang Drive. */
export default function NoAccess() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 px-6">
      <Wordmark className="mb-4 text-5xl" />
      <h1 className="text-3xl font-semibold tracking-tight">You don&apos;t have access to Clang Drive yet</h1>
      <p>
        You&apos;re signed in, but your account hasn&apos;t been invited to Clang Drive. Ask Clinton to add you, then
        reload this page.
      </p>
      <form method="post" action={`${authBaseUrl()}/logout`}>
        <input type="hidden" name="redirect_uri" value="https://drive.clintonlangosch.com/" />
        <button type="submit" className="underline underline-offset-4">
          Sign in with a different account
        </button>
      </form>
    </main>
  );
}
