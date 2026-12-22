import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Shared with me" };

export default function SharedPage() {
  return (
    <>
      <PageHeader title="Shared with me" />
      <EmptyState title="Nothing shared with you yet">
        <p>
          When someone shares a file or folder with you, it appears here. A shared folder includes everything inside it,
          including what&apos;s added later.
        </p>
        <p>Shared drives you belong to are listed separately, under Shared drives.</p>
      </EmptyState>
    </>
  );
}
