"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";

function Results() {
  const q = useSearchParams().get("q");
  return (
    <>
      <PageHeader eyebrow="Search" title={q ? <>&ldquo;{q}&rdquo;</> : "Search"} />
      <EmptyState title="Search isn't ready yet">
        <p>
          Soon this finds files by name, the person who added them, folder, tags, description and the text inside
          documents and scans.
        </p>
      </EmptyState>
    </>
  );
}

export default function SearchPage() {
  return (
    <Suspense>
      <Results />
    </Suspense>
  );
}
