import JSZip from "jszip";
import type { AlbumItem, VisibleFields } from "../types";
import { sanitizeDownloadFilename } from "./filenames";
import type { DateFormatter, TimeFormatter } from "./dateFormat";

export type ExportLabels = {
  /** "photos" — shown after the item count on covers. */
  photoCount: string;
  videoLabel: string;
  /** Link text under a video placeholder in documents. */
  openVideo: string;
  /** Cover note reminding to keep the media/ folder next to the file. */
  videoFolderNote: string;
};

export type DocumentExportOptions = {
  title: string;
  rtl: boolean;
  visibleFields: VisibleFields;
  labels: ExportLabels;
  /** Turns the chat's raw date into the format the user picked. */
  formatDate: DateFormatter;
  /** Turns the chat's raw time into the format the user picked. */
  formatTime: TimeFormatter;
};

export function itemDateTime(
  item: AlbumItem,
  visibleFields: VisibleFields,
  formatDate: DateFormatter,
  formatTime: TimeFormatter
): string {
  return [visibleFields.date ? formatDate(item.dateRaw) : "", visibleFields.time ? formatTime(item.timeRaw) : ""]
    .filter(Boolean)
    .join(" · ");
}

/** Text lines for an item, in reading order. Empty captions are left out:
 * a "no caption" placeholder is useful while editing, not in a keepsake. */
export function itemText(
  item: AlbumItem,
  visibleFields: VisibleFields,
  formatDate: DateFormatter,
  formatTime: TimeFormatter
) {
  return {
    sender: visibleFields.sender ? item.sender ?? "" : "",
    dateTime: itemDateTime(item, visibleFields, formatDate, formatTime),
    caption: visibleFields.caption ? item.caption.trim() : "",
  };
}

const STRONG_CHAR = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

/** Direction of a piece of text from its first strong character (what
 * dir="auto" does in HTML), so a Hebrew caption in an English album — or the
 * other way round — keeps its punctuation in the right place. */
export function textIsRtl(text: string, fallback: boolean): boolean {
  const match = text.match(STRONG_CHAR);
  return match ? RTL_CHAR.test(match[0]) : fallback;
}

export function coverSubtitle(items: AlbumItem[], labels: ExportLabels): string {
  return `${items.length} ${labels.photoCount}`;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking synchronously can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Downloads a document on its own, or — when it links to videos, which no
 * document format can embed as reliably playable media — zipped together
 * with a media/ folder so the relative links keep working once extracted.
 */
export async function downloadDocument(
  documentBlob: Blob,
  title: string,
  extension: "docx" | "pptx",
  zipSuffix: string,
  videoFiles: { filename: string; blob: Blob }[]
): Promise<void> {
  const safeTitle = sanitizeDownloadFilename(title);
  if (videoFiles.length === 0) {
    downloadBlob(documentBlob, `${safeTitle}.${extension}`);
    return;
  }
  const zip = new JSZip();
  zip.file(`${safeTitle}.${extension}`, documentBlob);
  const mediaFolder = zip.folder("media");
  if (!mediaFolder) throw new Error("Could not create media folder in zip");
  for (const { filename, blob } of videoFiles) {
    mediaFolder.file(filename, blob);
  }
  downloadBlob(await zip.generateAsync({ type: "blob" }), `${safeTitle} (${zipSuffix}).zip`);
}
