"use client";

import { useParams } from "next/navigation";
import { FolderView } from "@/components/files/folder-view";

export default function DriveRootPage() {
  const { driveId } = useParams<{ driveId: string }>();
  return <FolderView key={driveId} driveId={driveId} />;
}
