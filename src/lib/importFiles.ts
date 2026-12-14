import JSZip from "jszip";
import type { AlbumItem, AlbumManifest, MediaFile } from "../types";
import {
  MAX_ZIP_SIZE_BYTES,
  MEDIA_EXTENSIONS,
  ZipImportError,
  getExtension,
  looksLikeChatFile,
  mediaTypeFor,
} from "./zipUtils";

/** One file from whatever the user handed over: a ZIP's entry or a file from a folder. */
type SourceFile = {
  path: string;
  blob: () => Promise<Blob>;
  text: () => Promise<string>;
};

/** What the user picked or dropped, before it is read. */
export type ImportInput =
  | { kind: "zip"; file: File }
  | { kind: "files"; name: string; files: { path: string; file: File }[] };

export type ImportResult =
  | { kind: "chat"; name: string; chatText: string; mediaFiles: MediaFile[] }
  | { kind: "album"; name: string; manifest: AlbumManifest; items: AlbumItem[]; mediaFiles: MediaFile[] };

export const ALBUM_MANIFEST_NAME = "album.json";

async function sourceFiles(input: ImportInput): Promise<SourceFile[]> {
  if (input.kind === "files") {
    return input.files.map(({ path, file }) => ({
      path,
      blob: async () => file,
      text: () => file.text(),
    }));
  }

  if (input.file.size > MAX_ZIP_SIZE_BYTES) {
    throw new ZipImportError("too-large", "This ZIP file is too large to process in the browser.");
  }
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(input.file);
  } catch {
    throw new ZipImportError("invalid-zip", "This does not look like a valid ZIP file.");
  }
  return Object.values(zip.files)
    .filter((entry) => !entry.dir && !entry.name.startsWith("__MACOSX/"))
    .map((entry) => ({
      path: entry.name,
      blob: () => entry.async("blob"),
      text: () => entry.async("string"),
    }));
}

function basename(path: string): string {
  return path.split("/").pop() || path;
}

function dirname(path: string): string {
  const index = path.lastIndexOf("/");
  return index === -1 ? "" : path.slice(0, index + 1);
}

async function toMediaFile(source: SourceFile): Promise<MediaFile> {
  const blob = await source.blob();
  const filename = basename(source.path);
  return {
    filename,
    blob,
    url: URL.createObjectURL(blob),
    type: mediaTypeFor(filename, getExtension(filename)),
  };
}

function isManifest(value: unknown): value is AlbumManifest {
  const manifest = value as AlbumManifest;
  return (
    typeof manifest === "object" &&
    manifest !== null &&
    manifest.format === "chat-album" &&
    Array.isArray(manifest.items)
  );
}

let idCounter = 0;
function nextId(): string {
  idCounter += 1;
  return `album-${idCounter}-${Date.now().toString(36)}`;
}

/**
 * Reads a WhatsApp chat export (ZIP or unzipped folder) or a digital album
 * this app exported earlier (identified by its album.json), entirely in memory.
 */
export async function readImport(input: ImportInput, onProgress?: (percent: number) => void): Promise<ImportResult> {
  const files = await sourceFiles(input);
  if (files.length === 0) {
    throw new ZipImportError("invalid-zip", "The file is empty.");
  }
  const name = input.kind === "zip" ? input.file.name : input.name;

  // An album exported by this app: rebuild its items exactly as they were.
  const manifestFile = files
    .filter((file) => basename(file.path) === ALBUM_MANIFEST_NAME)
    .sort((a, b) => a.path.length - b.path.length)[0];
  if (manifestFile) {
    let manifest: unknown;
    try {
      manifest = JSON.parse(await manifestFile.text());
    } catch {
      manifest = null;
    }
    if (isManifest(manifest)) {
      const base = dirname(manifestFile.path);
      const byPath = new Map(files.map((file) => [file.path, file]));
      const mediaFiles: MediaFile[] = [];
      const items: AlbumItem[] = [];
      let processed = 0;
      for (const entry of manifest.items) {
        processed += 1;
        const source = byPath.get(base + entry.file) ?? byPath.get(entry.file);
        if (!source) continue;
        const media = await toMediaFile(source);
        // An exported album only holds photos and videos; trust its record.
        media.type = entry.type === "video" ? "video" : "image";
        mediaFiles.push(media);
        items.push({
          id: nextId(),
          media,
          dateRaw: entry.date ?? "",
          timeRaw: entry.time ?? "",
          sender: entry.sender || undefined,
          caption: entry.caption ?? "",
          confidence: entry.confidence ?? "high",
        });
        onProgress?.(Math.round((processed / manifest.items.length) * 100));
      }
      if (items.length === 0) {
        throw new ZipImportError("album-empty", "None of the album's photos were found next to album.json.");
      }
      return { kind: "album", name, manifest, items, mediaFiles };
    }
  }

  const chatFile = files.find((file) => looksLikeChatFile(basename(file.path)));
  if (!chatFile) {
    throw new ZipImportError("no-chat", "Could not find a WhatsApp chat text file (_chat.txt).");
  }
  const chatText = await chatFile.text();

  const mediaSources = files.filter((file) => MEDIA_EXTENSIONS.includes(getExtension(file.path)));
  const mediaFiles: MediaFile[] = [];
  let processed = 0;
  for (const source of mediaSources) {
    mediaFiles.push(await toMediaFile(source));
    processed += 1;
    onProgress?.(Math.round((processed / Math.max(mediaSources.length, 1)) * 100));
  }
  return { kind: "chat", name, chatText, mediaFiles };
}

/** Collects files from a drop, walking into dropped folders. */
export async function inputFromDataTransfer(dataTransfer: DataTransfer): Promise<ImportInput | null> {
  // webkitGetAsEntry must be called synchronously, before any await.
  const entries = Array.from(dataTransfer.items ?? [])
    .map((item) => (item.kind === "file" ? item.webkitGetAsEntry?.() : null))
    .filter((entry): entry is FileSystemEntry => Boolean(entry));
  const plainFiles = Array.from(dataTransfer.files ?? []);

  if (entries.length === 0) {
    if (plainFiles.length === 1 && /\.zip$/i.test(plainFiles[0].name)) return { kind: "zip", file: plainFiles[0] };
    if (plainFiles.length === 0) return null;
    return { kind: "files", name: plainFiles[0].name, files: plainFiles.map((file) => ({ path: file.name, file })) };
  }

  if (entries.length === 1 && entries[0].isFile && /\.zip$/i.test(entries[0].name)) {
    const file = plainFiles[0] ?? (await entryFile(entries[0] as FileSystemFileEntry));
    return { kind: "zip", file };
  }

  const collected: { path: string; file: File }[] = [];
  for (const entry of entries) {
    await walkEntry(entry, "", collected);
  }
  return { kind: "files", name: entries[0].name, files: collected };
}

function entryFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

async function walkEntry(entry: FileSystemEntry, prefix: string, out: { path: string; file: File }[]): Promise<void> {
  if (entry.isFile) {
    out.push({ path: prefix + entry.name, file: await entryFile(entry as FileSystemFileEntry) });
    return;
  }
  if (!entry.isDirectory) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // readEntries returns results in batches until it returns an empty one.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) break;
    for (const child of batch) {
      await walkEntry(child, `${prefix}${entry.name}/`, out);
    }
  }
}

/** Files picked through an <input webkitdirectory>, keeping their folder paths. */
export function inputFromFolderPicker(fileList: FileList): ImportInput | null {
  const files = Array.from(fileList);
  if (files.length === 0) return null;
  const name = files[0].webkitRelativePath.split("/")[0] || files[0].name;
  return { kind: "files", name, files: files.map((file) => ({ path: file.webkitRelativePath || file.name, file })) };
}
