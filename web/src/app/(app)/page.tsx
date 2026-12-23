import { Suspense } from "react";
import { RecentView } from "@/components/home/recent-view";

export const metadata = { title: "Recent" };

export default function RecentPage() {
  return (
    <Suspense>
      <RecentView />
    </Suspense>
  );
}
