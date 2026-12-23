import { Suspense, type ReactNode } from "react";
import { BottomNav } from "./bottom-nav";
import { Rail } from "./rail";
import { TopBar } from "./top-bar";
import { Wordmark } from "@/components/brand/wordmark";

/**
 * Desktop: rail | (top bar / page). Phone: top bar / page / bottom bar. The page scrolls on its own
 * so the bars stay put. Everything that reads the URL sits in its own Suspense boundary: with
 * cacheComponents, URL hooks suspend on dynamic routes (/drive/[id]) during prerendering, and the
 * boundaries keep the rest of the shell static.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid h-dvh grid-rows-[auto_1fr_auto] md:grid-cols-[16.5rem_1fr] md:grid-rows-[auto_1fr]">
      <aside className="hidden border-r border-rule bg-paper-raised md:row-span-2 md:block">
        <Suspense fallback={<RailFallback />}>
          <Rail />
        </Suspense>
      </aside>
      <Suspense fallback={<div className="h-16 border-b border-rule" />}>
        <TopBar />
      </Suspense>
      <main id="main" className="min-h-0 overflow-y-auto">
        <Suspense>{children}</Suspense>
      </main>
      <div className="md:hidden">
        <Suspense fallback={<div className="min-h-14 border-t border-rule bg-paper-raised" />}>
          <BottomNav />
        </Suspense>
      </div>
    </div>
  );
}

function RailFallback() {
  return (
    <div className="px-6 py-5">
      <Wordmark className="text-[1.75rem]" />
    </div>
  );
}
