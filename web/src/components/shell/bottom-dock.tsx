import type { ReactNode } from "react";
import { ToastStack } from "@/components/toast/toast-stack";
import { ZipProgress } from "@/components/zip/zip-progress";

/**
 * What floats at the bottom of the screen: toasts, folder zips, then the upload tray under them. Bottom right
 * and 26rem wide on desktop; full width (8px in from each edge) above the bottom bar on phones.
 * The column itself lets clicks through, so it never blocks the page between its slips.
 */
export function BottomDock({ tray }: { tray: ReactNode }) {
  return (
    <div className="pointer-events-none fixed inset-x-2 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 flex flex-col gap-2 *:pointer-events-auto md:inset-x-auto md:right-5 md:bottom-5 md:w-[26rem]">
      <ToastStack />
      <ZipProgress />
      {tray}
    </div>
  );
}
