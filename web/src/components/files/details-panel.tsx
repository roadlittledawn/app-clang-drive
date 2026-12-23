"use client";

import { Download, Eye, EyeOff, FolderDown, FolderInput, Pencil, Share2, Sparkles, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { driveHref } from "@/components/shell/nav";
import { TokenInput } from "@/components/ui/token-input";
import type { MetadataInput } from "@/gql/graphql";
import { ApiError } from "@/lib/api/graphql";
import { formatBytes } from "@/lib/format";
import { downloadFile } from "@/lib/hooks/download";
import { useItem, useRenameItem, useRetryProcessing, useSetSkipContents, useUpdateMetadata, type ItemDetails } from "@/lib/hooks/items";
import { formatDateTime, typeLabel } from "@/lib/items/labels";
import { formatDateValue, searchHref } from "@/lib/search/syntax";
import { zipFolder } from "@/lib/zip/start";
import { ItemIcon } from "./item-icon";
import { RenameField } from "./rename-field";
import { canShareRole, ShareSection } from "./share-section";

const folderHref = (driveId: string, id: string) => `${driveHref(driveId)}/folder/${id}`;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");
/** "1.2 GB · 340 files", counting files in folders inside it too. */
export const folderSize = ({ files, bytes }: { files: number; bytes: number }) =>
  files === 0 ? "Empty" : `${formatBytes(bytes)} · ${files.toLocaleString("en-US")} ${files === 1 ? "file" : "files"}`;
export const canEditRole = (role: string) => role === "OWNER" || role === "MANAGER" || role === "EDITOR";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-3 border-b border-rule py-2.5 last:border-b-0">
      <dt className="label-caps pt-0.5">{label}</dt>
      <dd className="min-w-0 text-sm break-words text-ink">{children}</dd>
    </div>
  );
}

const Empty = ({ children = "—" }: { children?: ReactNode }) => <span className="text-ink-muted">{children}</span>;
const Suggested = () => (
  <span className="ml-1.5 inline-flex items-center gap-0.5 align-middle text-xs text-ink-muted" title="Suggested by AI">
    <Sparkles size={11} aria-hidden />
    <span className="sr-only">(suggested by AI)</span>
  </span>
);

/**
 * A file or folder's details in a side panel beside the listing (a full-height sheet on phones),
 * with rename, "Move to…" and the metadata editor for editors (R18, R19, R23).
 */
export function DetailsPanel({
  itemId,
  onClose,
  onMove,
  onPreview,
  onTrash,
  startSharing = false,
}: {
  itemId: string;
  /** Open with the share field focused (a folder's Share button). */
  startSharing?: boolean;
  onClose: () => void;
  /** Left out where there's no folder to move within (Shared with me). */
  onMove?: (item: ItemDetails) => void;
  onPreview: (item: ItemDetails) => void;
  /** Moves it to the trash (editors); left out where the page can't follow it there. */
  onTrash?: (item: ItemDetails) => void;
}) {
  const { data: item, isPending, isError, error } = useItem(itemId);
  const rename = useRenameItem();
  const heading = useRef<HTMLHeadingElement>(null);
  const shareInput = useRef<HTMLInputElement>(null);
  const [renaming, setRenaming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [downloadError, setDownloadError] = useState<string>();

  useEffect(() => {
    if (!startSharing) heading.current?.focus();
  }, [itemId, startSharing]);
  const loaded = !!item;
  useEffect(() => {
    if (startSharing && loaded) shareInput.current?.focus();
  }, [startSharing, loaded]);

  const shell = (title: ReactNode, children: ReactNode) => (
    <aside
      aria-labelledby="details-heading"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onClose();
      }}
      className="fixed inset-0 z-30 flex flex-col overflow-y-auto bg-paper md:sticky md:top-0 md:z-auto md:h-[calc(100dvh-4rem)] md:w-[24rem] md:shrink-0 md:border-l md:border-rule md:bg-paper-raised"
    >
      <div className="flex items-start justify-between gap-3 px-6 pt-6">
        <div className="min-w-0 flex-1">
          <p className="label-caps">Details</p>
          {title}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="grid size-9 shrink-0 place-items-center rounded-sm text-ink-muted hover:bg-paper-sunken hover:text-ink"
        >
          <X size={18} aria-hidden />
        </button>
      </div>
      <div className="flex flex-col gap-6 px-6 pt-4 pb-10">{children}</div>
    </aside>
  );
  const plainTitle = (text: string) => (
    <h2 id="details-heading" ref={heading} tabIndex={-1} className="font-display text-2xl leading-tight break-words outline-none">
      {text}
    </h2>
  );

  if (isPending) return shell(plainTitle("Loading…"), null);
  if (isError || !item) {
    const gone = error instanceof ApiError && error.code === "NOT_FOUND";
    return shell(plainTitle(gone ? "Not available" : "Couldn't load details"), (
      <p className="text-sm text-ink-muted">{gone ? "It may have been moved to the trash, or you no longer have access." : messageOf(error)}</p>
    ));
  }

  const editable = canEditRole(item.myRole);
  const viaShare = item.drive.myRole === "NONE";
  const driveName = viaShare ? "Shared with me" : item.drive.kind === "PERSONAL" ? "My Files" : item.drive.name;

  const title = renaming ? (
    <div className="mt-1">
      <RenameField
        name={item.name}
        kind={item.kind}
        onRename={(name) => rename.mutateAsync({ id: item.id, name })}
        onDone={() => {
          setRenaming(false);
          requestAnimationFrame(() => heading.current?.focus());
        }}
      />
    </div>
  ) : (
    <h2 id="details-heading" ref={heading} tabIndex={-1} className="flex items-start gap-2 font-display text-2xl leading-tight break-words outline-none">
      <span className="pt-1.5">
        <ItemIcon kind={item.kind} category={item.category} size={20} />
      </span>
      <span className="min-w-0">{item.name}</span>
    </h2>
  );

  const button = "inline-flex h-9 items-center gap-1.5 rounded-md border border-rule-strong px-3 text-sm font-medium text-ink hover:bg-paper-sunken";

  return shell(
    title,
    <>
      {item.thumbnailUrl && !editing && (
        <button
          type="button"
          onClick={() => onPreview(item)}
          aria-label={`Preview ${item.name}`}
          className="block overflow-hidden rounded-md border border-rule bg-paper-sunken"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- a private, signed S3 link: next/image can't optimize it */}
          <img src={item.thumbnailUrl} alt="" className="mx-auto max-h-64 w-auto object-contain" />
        </button>
      )}
      {item.kind === "FILE" && !editing && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onPreview(item)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent px-3.5 text-sm font-semibold text-on-accent hover:bg-accent-strong"
          >
            <Eye size={15} aria-hidden /> Preview
          </button>
          <button
            type="button"
            onClick={() => {
              setDownloadError(undefined);
              downloadFile(item.id).catch((err) => setDownloadError(messageOf(err)));
            }}
            className={button}
          >
            <Download size={15} aria-hidden /> Download
          </button>
          {downloadError && (
            <p role="alert" className="w-full text-sm text-signal">
              {downloadError}
            </p>
          )}
        </div>
      )}
      {item.kind === "FOLDER" && !editing && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void zipFolder(item)} className={button}>
            <FolderDown size={15} aria-hidden /> Download as zip
          </button>
        </div>
      )}
      {editable && !editing && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setRenaming(true)} className={button} aria-keyshortcuts="F2">
            <Pencil size={15} aria-hidden /> Rename
          </button>
          {onMove && (
            <button type="button" onClick={() => onMove(item)} className={button}>
              <FolderInput size={15} aria-hidden /> Move to…
            </button>
          )}
          <button type="button" onClick={() => setEditing(true)} className={button}>
            Edit details
          </button>
          {canShareRole(item.myRole) && (
            <button type="button" onClick={() => shareInput.current?.focus()} className={button}>
              <Share2 size={15} aria-hidden /> Share
            </button>
          )}
          {onTrash && (
            <button type="button" onClick={() => onTrash(item)} className={`${button} hover:text-signal`} aria-keyshortcuts="Delete">
              <Trash2 size={15} aria-hidden /> Move to trash
            </button>
          )}
        </div>
      )}

      {editing ? (
        <MetadataEditor item={item} onDone={() => setEditing(false)} />
      ) : (
        <section aria-labelledby="about-heading">
          <h3 id="about-heading" className="sr-only">
            About
          </h3>
          <dl>
            <Field label="Description">
              {item.description ? (
                <span className="font-display text-base whitespace-pre-line italic">
                  {item.description.value}
                  {item.description.source === "AI" && <Suggested />}
                </span>
              ) : (
                <Empty>{editable ? "None yet: add one with Edit details" : "—"}</Empty>
              )}
            </Field>
            <Field label="Tags">
              {item.tags.length ? (
                <ul className="flex flex-wrap gap-1.5" aria-label="Tags">
                  {item.tags.map((t) => (
                    <li key={t.name}>
                      <Link
                        href={searchHref(t.name)}
                        className="inline-flex h-6 items-center rounded-full bg-paper-sunken px-2.5 text-sm hover:bg-accent-soft hover:text-accent-strong"
                      >
                        {t.name}
                        {t.source === "AI" && <Suggested />}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty />
              )}
            </Field>
            <Field label="People">{item.people.length ? item.people.join(", ") : <Empty />}</Field>
            <Field label="Place">{item.place ?? <Empty />}</Field>
            <Field label="From">{item.date ? formatDateValue(item.date) : <Empty />}</Field>
          </dl>
        </section>
      )}

      <section aria-labelledby="info-heading">
        <h3 id="info-heading" className="label-caps mb-1 text-ink">
          Information
        </h3>
        <dl>
          <Field label="Type">
            <span title={item.mimeType ?? undefined}>{typeLabel(item)}</span>
          </Field>
          {item.kind === "FILE" && <Field label="Size">{formatBytes(item.size)}</Field>}
          {item.contents && <Field label="Size">{folderSize(item.contents)}</Field>}
          <Field label="Location">
            <Link href={viaShare ? "/shared" : driveHref(item.driveId)} className="underline-offset-4 hover:underline">
              {driveName}
            </Link>
            {item.path.map((p) => (
              <span key={p.id}>
                <span className="text-ink-muted"> / </span>
                <Link href={folderHref(item.driveId, p.id)} className="underline-offset-4 hover:underline">
                  {p.name}
                </Link>
              </span>
            ))}
          </Field>
          <Field label="Added by">{item.uploaderName}</Field>
          <Field label="Added">
            <span className="tabular">{formatDateTime(item.createdAt)}</span>
          </Field>
          <Field label="Modified">
            <span className="tabular">{formatDateTime(item.modifiedAt)}</span>
          </Field>
          <Field label="Last edited by">{item.lastEditor.name ?? item.lastEditor.email ?? <Empty />}</Field>
          {item.processing && (
            <Field label="Search">
              <ProcessingStatus item={item} canRetry={editable} />
            </Field>
          )}
        </dl>
      </section>

      <ContentsPrivacy item={item} editable={editable} />

      <ShareSection item={item} inputRef={shareInput} />
    </>,
  );
}

/**
 * "Don't read contents" (R56): a switch for editors. On, nothing inside is read for search or sent
 * to AI, and what was read is forgotten. Shown as on, and locked, when a folder above has it on.
 */
function ContentsPrivacy({ item, editable }: { item: ItemDetails; editable: boolean }) {
  const set = useSetSkipContents();
  const inherited = item.contentsPrivate && !item.skipContents;
  const on = item.skipContents || item.contentsPrivate;
  const what = item.kind === "FOLDER" ? "anything in this folder" : "this file";
  return (
    <section aria-labelledby="privacy-heading">
      <h3 id="privacy-heading" className="label-caps mb-2 text-ink">
        Privacy
      </h3>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 text-sm">
          <p id="privacy-label" className="flex items-center gap-1.5 font-medium text-ink">
            <EyeOff size={14} aria-hidden className={on ? "text-accent" : "text-ink-muted"} />
            Don’t read contents
          </p>
          <p id="privacy-help" className="mt-1 text-ink-muted">
            {inherited ? (
              item.contentsPrivateFrom ? (
                <>
                  On for everything in{" "}
                  <Link href={folderHref(item.driveId, item.contentsPrivateFrom.id)} className="text-ink underline underline-offset-2">
                    {item.contentsPrivateFrom.name}
                  </Link>
                  .{" "}
                </>
              ) : (
                "On for a folder this is in. "
              )
            ) : null}
            {on
              ? `The words inside ${what} aren’t searchable, and nothing is sent to AI. Names and details you enter still are.`
              : `For tax returns, IDs and other private papers: the words inside ${what} won’t be read for search or sent to AI, and anything already read is forgotten.`}
          </p>
          {set.isError && (
            <p role="alert" className="mt-1 text-signal">
              {messageOf(set.error)}
            </p>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={!!on}
          aria-labelledby="privacy-label"
          aria-describedby="privacy-help"
          disabled={!editable || inherited || set.isPending}
          onClick={() => set.mutate({ id: item.id, skip: !item.skipContents })}
          className={`relative mt-0.5 inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 ${on ? "border-accent bg-accent" : "border-rule-strong bg-paper-sunken"}`}
        >
          <span aria-hidden className={`block size-4.5 rounded-full shadow-sm transition-transform motion-reduce:transition-none ${on ? "translate-x-[1.125rem] bg-on-accent" : "translate-x-0.5 bg-ink-muted"}`} />
        </button>
      </div>
    </section>
  );
}

/** What the processor did with a file (R47), with Try again when it failed or got stuck (R51). */
function ProcessingStatus({ item, canRetry }: { item: ItemDetails; canRetry: boolean }) {
  const retry = useRetryProcessing();
  const p = item.processing!;
  const isImage = item.category === "image";
  let text: ReactNode;
  switch (p.status) {
    case "PENDING":
    case "PROCESSING":
      text = <span className="text-ink-muted">{isImage ? "Making a thumbnail…" : "Reading the file for search…"}</span>;
      break;
    case "DONE":
      text = p.ai === "PRIVATE"
        ? <Empty>Not read: “Don’t read contents” is on</Empty>
        : item.hasText ? "Words inside are searchable" : isImage ? "Thumbnail ready" : <Empty>No text found inside</Empty>;
      break;
    case "SKIPPED":
      text = <Empty>{p.error ?? "Not read"}</Empty>;
      break;
    case "FAILED":
      text = <span className="text-signal">{p.error ?? "Couldn't be read."}</span>;
      break;
  }
  const aiNote =
    p.status === "DONE" && p.ai === "LIMIT"
      ? "AI suggestions are paused until next month."
      : p.status === "DONE" && p.ai === "FAILED"
        ? "AI couldn't describe this file."
        : undefined;
  return (
    <span className="flex flex-col items-start gap-1.5">
      {text}
      {aiNote && <span className="text-xs text-ink-muted">{aiNote}</span>}
      {canRetry && p.canRetry && (
        <button
          type="button"
          disabled={retry.isPending}
          onClick={() => retry.mutate(item.id)}
          className="text-sm text-accent underline underline-offset-2 disabled:opacity-60"
        >
          {retry.isPending ? "Trying again…" : "Try again"}
        </button>
      )}
      {retry.isError && (
        <span role="alert" className="text-sm text-signal">
          {messageOf(retry.error)}
        </span>
      )}
    </span>
  );
}

/** Edits description, tags, people, place and date. Sends only what changed, so AI suggestions left alone stay marked as such. */
export function MetadataEditor({ item, onDone }: { item: ItemDetails; onDone: () => void }) {
  const update = useUpdateMetadata();
  const [description, setDescription] = useState(item.description?.value ?? "");
  const [tags, setTags] = useState(item.tags.map((t) => t.name));
  const [people, setPeople] = useState(item.people);
  const [place, setPlace] = useState(item.place ?? "");
  const [date, setDate] = useState(item.date ?? "");
  const [error, setError] = useState<string>();

  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  async function save() {
    const input: MetadataInput = {};
    if (description.trim() !== (item.description?.value ?? "")) input.description = description.trim() || null;
    if (!same(tags, item.tags.map((t) => t.name))) input.tags = tags;
    if (!same(people, item.people)) input.people = people;
    if (place.trim() !== (item.place ?? "")) input.place = place.trim() || null;
    if (date.trim() !== (item.date ?? "")) input.date = date.trim() || null;
    if (Object.keys(input).length === 0) return onDone();
    setError(undefined);
    try {
      await update.mutateAsync({ id: item.id, input });
      onDone();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  const input = "h-9 w-full rounded-sm border border-rule-strong bg-paper px-2 text-sm text-ink";
  return (
    <form
      aria-label="Edit details"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onDone();
        }
      }}
      className="flex flex-col gap-4"
    >
      <div>
        <label htmlFor="meta-description" className="label-caps mb-1.5 block">
          Description
        </label>
        <textarea
          id="meta-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={4}
          maxLength={5000}
          autoFocus
          placeholder="What is it? Who's in it? Why does it matter?"
          className="w-full rounded-sm border border-rule-strong bg-paper p-2 text-sm text-ink"
        />
      </div>
      <TokenInput id="meta-tags" label="Tags" values={tags} onChange={setTags} placeholder="Type a tag, then Enter" />
      <TokenInput id="meta-people" label="People" values={people} onChange={setPeople} placeholder="Type a name, then Enter" />
      <div>
        <label htmlFor="meta-place" className="label-caps mb-1.5 block">
          Place
        </label>
        <input id="meta-place" value={place} onChange={(e) => setPlace(e.target.value)} maxLength={200} className={input} />
      </div>
      <div>
        <label htmlFor="meta-date" className="label-caps mb-1.5 block">
          From
        </label>
        <input
          id="meta-date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          placeholder="1985, 1985-06 or 1985-06-15"
          aria-describedby="meta-date-hint"
          inputMode="numeric"
          className={input}
        />
        <p id="meta-date-hint" className="mt-1 text-xs text-ink-muted">
          When it&rsquo;s from, not when it was added. A year is enough.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-signal">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={update.isPending}
          className="inline-flex h-9 items-center rounded-md bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-60"
        >
          {update.isPending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onDone} className="inline-flex h-9 items-center rounded-md px-3 text-sm text-ink hover:bg-paper-sunken">
          Cancel
        </button>
      </div>
    </form>
  );
}
