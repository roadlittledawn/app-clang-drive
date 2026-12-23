import Link from "next/link";
import { ItemIcon } from "@/components/files/item-icon";
import { folderHref } from "@/components/files/folder-view";
import { driveHref } from "@/components/shell/nav";
import type { SearchQuery } from "@/gql/graphql";
import { formatBytes, formatModified } from "@/lib/format";

export type Hit = SearchQuery["search"]["hits"][number];

/**
 * Where a result opens: a folder itself, or a file's folder with the file picked out. A file shared
 * on its own (its folder isn't the user's to open) opens in Shared with me.
 */
export function locationHref(item: Hit["item"]): string {
  if (item.kind === "FOLDER") return folderHref(item.driveId, item.id);
  if (item.drive.myRole === "NONE" && !item.parentId) return `/shared?item=${item.id}`;
  const base = item.parentId ? folderHref(item.driveId, item.parentId) : driveHref(item.driveId);
  return `${base}?item=${item.id}`;
}

function Snippet({ hit }: { hit: Hit }) {
  const h = hit.highlights[0];
  if (!h) return null;
  return (
    <p className="mt-1 line-clamp-2 font-display text-[0.95rem] font-normal leading-snug tracking-normal text-ink-muted italic">
      {h.field === "description.value" ? "" : "…"}
      {h.parts.map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded-[2px] bg-accent-soft px-0.5 font-medium text-ink not-italic">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
      {h.field === "description.value" ? "" : "…"}
    </p>
  );
}

/** Results as catalog entries: name, where it lives in small caps, then a highlighted passage (R43). */
export function SearchResults({ hits, revealCount = 0 }: { hits: Hit[]; revealCount?: number }) {
  return (
    <ol className="px-gutter" aria-label="Results">
      {hits.map((hit, i) => {
        const { item } = hit;
        const where = [hit.driveName, ...item.path.map((p) => p.name)].join(" / ");
        const meta = [
          item.kind === "FOLDER" ? "Folder" : formatBytes(item.size),
          item.uploaderName,
          formatModified(item.modifiedAt),
        ].join(" · ");
        return (
          <li
            key={item.id}
            className={`border-b border-rule ${i < revealCount ? "animate-reveal" : ""}`}
            style={i < revealCount ? ({ "--i": Math.min(i, 12) } as React.CSSProperties) : undefined}
          >
            <Link href={locationHref(item)} className="group flex gap-3 py-3.5 hover:bg-paper-raised">
              <span className="pt-0.5">
                <ItemIcon kind={item.kind} category={item.category} size={20} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-ink group-hover:underline group-hover:underline-offset-2">
                  {item.name}
                </span>
                <span className="label-caps block truncate font-medium tracking-[0.06em]">{where}</span>
                <Snippet hit={hit} />
              </span>
              <span className="tabular hidden shrink-0 pt-0.5 text-sm text-ink-muted sm:block">{meta}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
