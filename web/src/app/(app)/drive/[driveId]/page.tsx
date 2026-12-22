"use client";

import { useParams } from "next/navigation";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { useDrives } from "@/lib/hooks/drives";

const ROLE_LABEL: Record<string, string> = {
  OWNER: "Yours",
  MANAGER: "Shared drive · You manage it",
  EDITOR: "Shared drive · You can edit",
  VIEWER: "Shared drive · You can view",
};

export default function DrivePage() {
  const { driveId } = useParams<{ driveId: string }>();
  const { data, isPending, isError } = useDrives();
  const drive = data?.find((d) => d.id === driveId);

  if (isPending) return <PageHeader title={<span className="text-ink-muted">Loading…</span>} />;
  if (isError || !drive) {
    return (
      <>
        <PageHeader title="Drive not found" />
        <EmptyState title="It may have been deleted, or you're not a member">
          <p>Ask one of its managers to add you, or pick a drive from the list.</p>
        </EmptyState>
      </>
    );
  }

  const personal = drive.kind === "PERSONAL";
  return (
    <>
      <PageHeader eyebrow={ROLE_LABEL[drive.myRole]} title={personal ? "My Files" : drive.name} />
      <EmptyState title={personal ? "Your files live here" : `Nothing in ${drive.name} yet`}>
        <p>
          {personal
            ? "Only you can see what's in My Files, unless you share something from it."
            : "Everyone in this drive can see what's in it. Editors and managers can add to it."}
        </p>
        <p>
          Drag files or whole folders onto this page to upload them, or make a <strong>New folder</strong> to start
          organizing.
        </p>
      </EmptyState>
    </>
  );
}
