import { Suspense } from "react";
import { SharedView } from "@/components/shared/shared-view";

export const metadata = { title: "Shared with me" };

export default function SharedPage() {
  return (
    <Suspense>
      <SharedView />
    </Suspense>
  );
}
