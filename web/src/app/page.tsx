import { SignedInUser } from "./signed-in-user";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 px-6">
      <h1 className="text-4xl font-semibold tracking-tight">Clang Drive</h1>
      <SignedInUser />
    </main>
  );
}
