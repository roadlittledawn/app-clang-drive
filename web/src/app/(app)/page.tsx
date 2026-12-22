import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export default function RecentPage() {
  return (
    <>
      <PageHeader eyebrow="Home" title="Recent" />
      <EmptyState title="Nothing recent yet">
        <p>Files you and your family add or change show up here, newest first, so you can pick up where you left off.</p>
        <p>
          Start in <strong>My Files</strong> or a shared drive.
        </p>
      </EmptyState>
    </>
  );
}
