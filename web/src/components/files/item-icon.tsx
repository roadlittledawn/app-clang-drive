import { File, FileArchive, FileSpreadsheet, FileText, Film, Folder, Image as ImageIcon, Music, Presentation } from "lucide-react";
import type { ComponentType } from "react";

type IconProps = { size?: number; className?: string; "aria-hidden"?: boolean };

const BY_CATEGORY: Record<string, { Icon: ComponentType<IconProps>; color: string }> = {
  image: { Icon: ImageIcon, color: "text-cat-image" },
  pdf: { Icon: FileText, color: "text-cat-pdf" },
  document: { Icon: FileText, color: "text-cat-document" },
  text: { Icon: FileText, color: "text-cat-document" },
  spreadsheet: { Icon: FileSpreadsheet, color: "text-cat-spreadsheet" },
  presentation: { Icon: Presentation, color: "text-cat-presentation" },
  video: { Icon: Film, color: "text-cat-media" },
  audio: { Icon: Music, color: "text-cat-media" },
  archive: { Icon: FileArchive, color: "text-cat-other" },
};

/** The glyph for a folder or a file's category, in its muted category hue. */
export function ItemIcon({ kind, category, size = 18 }: { kind: "FILE" | "FOLDER"; category?: string | null; size?: number }) {
  if (kind === "FOLDER") return <Folder size={size} aria-hidden className="shrink-0 fill-accent-soft text-accent" />;
  const { Icon, color } = BY_CATEGORY[category ?? ""] ?? { Icon: File, color: "text-cat-other" };
  return <Icon size={size} aria-hidden className={`shrink-0 ${color}`} />;
}
