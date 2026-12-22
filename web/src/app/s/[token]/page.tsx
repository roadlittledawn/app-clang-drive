import type { Metadata } from "next";
import { Suspense } from "react";
import { PublicLinkProviders } from "@/components/public/providers";
import { PublicView } from "@/components/public/public-view";

export const metadata: Metadata = {
  title: "Shared link",
  // The token is in the address: don't pass it on, and keep the page out of search engines (N3).
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

/** A public link (R34): no sign-in, no app shell. The token is read in the browser, so nothing here is per-link. */
export default function PublicLinkPage() {
  return (
    <PublicLinkProviders>
      <Suspense>
        <PublicView />
      </Suspense>
    </PublicLinkProviders>
  );
}
