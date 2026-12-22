import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Trash" };

export default function TrashPage() {
  return (
    <>
      <PageHeader title="Trash" />
      <EmptyState title="Trash is empty">
        <p>Deleted files and folders stay here for 30 days, so you can restore them. After that they&apos;re gone for good.</p>
      </EmptyState>
    </>
  );
}
