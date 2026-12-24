"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { FilterChips, type Person } from "@/components/search/filter-chips";
import { SearchResults } from "@/components/search/search-results";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadMore } from "@/components/ui/load-more";
import { PageHeader } from "@/components/ui/page-header";
import { useDrives, useMe } from "@/lib/hooks/drives";
import { useSearch } from "@/lib/hooks/search";
import { searchHref, textOf, tokensOf } from "@/lib/search/syntax";

function Results() {
  const router = useRouter();
  const q = useSearchParams().get("q") ?? "";
  const words = textOf(q);
  const search = useSearch(q);
  const { data: drives } = useDrives();
  const { data: me } = useMe();

  const driveNames = useMemo(() => drives?.map((d) => (d.kind === "PERSONAL" ? "My Files" : d.name)) ?? [], [drives]);
  const people = useMemo(() => {
    const byId = new Map<string, Person>();
    for (const d of drives ?? []) {
      for (const m of d.members) {
        if (m.person.id !== me?.id) byId.set(m.person.id, { email: m.person.email, name: m.person.name ?? m.person.email });
      }
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [drives, me?.id]);

  const pages = search.data?.pages;
  const hits = pages?.flatMap((p) => p.hits) ?? [];
  const ignored = pages?.[0]?.applied.ignored ?? [];
  const filtering = tokensOf(q).length > 0;
  const status = !q.trim()
    ? ""
    : search.isPending
      ? "Searching…"
      : search.isError
        ? "Search failed"
        : hits.length === 0
          ? "No matches"
          : `${hits.length}${search.hasNextPage ? "+" : ""} ${hits.length === 1 ? "result" : "results"}`;

  return (
    <>
      <title>{`${words || (q.trim() ? "Filtered search" : "Search")} · Clang Drive`}</title>
      <PageHeader eyebrow="Search" title={words ? <>&ldquo;{words}&rdquo;</> : filtering ? "Filtered" : "Search"} />
      <div className="flex flex-wrap items-center justify-between gap-3 px-gutter pb-4">
        <FilterChips q={q} onChange={(next) => router.replace(searchHref(next))} drives={driveNames} people={people} ignored={ignored} />
        <p role="status" className="tabular text-sm text-ink-muted">
          {status}
        </p>
      </div>

      {!q.trim() ? (
        <EmptyState title="Search everything you can open">
          <p>
            Type in the box above. It looks at names, folders, who added things, tags and descriptions, and the text
            inside documents, and forgives a typo.
          </p>
          <p>
            Narrow it with the filters, or type them: <strong>type:pdf</strong>, <strong>owner:me</strong>,{" "}
            <strong>in:&quot;My Files&quot;</strong>, <strong>after:2019</strong>, <strong>before:2020-06</strong>.
          </p>
        </EmptyState>
      ) : search.isError ? (
        <EmptyState title="Search didn't work">
          <p>
            {search.error.message}{" "}
            <button type="button" onClick={() => search.refetch()} className="text-accent underline underline-offset-2">
              Try again
            </button>
          </p>
        </EmptyState>
      ) : search.isPending ? (
        <ul className="px-gutter" aria-hidden>
          {Array.from({ length: 5 }, (_, i) => (
            <li key={i} className="space-y-2 border-b border-rule py-4">
              <span className="block h-3 rounded-sm bg-paper-sunken" style={{ width: `${35 + ((i * 13) % 30)}%` }} />
              <span className="block h-2 w-1/4 rounded-sm bg-paper-sunken" />
            </li>
          ))}
        </ul>
      ) : hits.length === 0 ? (
        <EmptyState title="Nothing matched">
          <p>Check the spelling of longer words, or try fewer of them.</p>
          {filtering && <p>The filters narrow it too: remove one to see more.</p>}
        </EmptyState>
      ) : (
        <div className={search.isPlaceholderData ? "opacity-60 transition-opacity" : ""}>
          <SearchResults hits={hits} revealCount={pages?.[0]?.hits.length ?? 0} />
          {search.hasNextPage && <LoadMore onMore={() => search.fetchNextPage()} loading={search.isFetchingNextPage} />}
        </div>
      )}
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
