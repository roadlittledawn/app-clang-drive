"use client";

import { useParams } from "next/navigation";
import { FolderView } from "@/components/files/folder-view";

export default function FolderPage() {
  const { driveId, folderId } = useParams<{ driveId: string; folderId: string }>();
  return <FolderView key={folderId} driveId={driveId} folderId={folderId} />;
}
