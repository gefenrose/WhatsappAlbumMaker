import type { DateFormatId, TimeFormatId } from "./lib/dateFormat";

export type ChatMessage = {
  id: string;
  dateRaw: string;
  timeRaw: string;
  timestamp?: Date;
  sender?: string;
  text: string;
  mediaFilenames: string[];
  isSystemMessage?: boolean;
};

export type MediaFile = {
  filename: string;
  blob: Blob;
  url: string;
  type: "image" | "video" | "other";
};

export type AlbumItem = {
  id: string;
  media: MediaFile;
  dateRaw: string;
  timeRaw: string;
  sender?: string;
  caption: string;
  sourceMessageId?: string;
  confidence: "high" | "medium" | "low";
};

export type Language = "en" | "he";

export type AlbumFilter = "all" | "with-caption" | "missing-caption";

export type VisibleFields = {
  date: boolean;
  time: boolean;
  sender: boolean;
  caption: boolean;
};

/** album.json, saved inside every exported digital album so the editor can
 * open it again with its captions, order and settings. */
export type AlbumManifest = {
  format: "chat-album";
  version: 1;
  title: string;
  language: Language;
  visibleFields: VisibleFields;
  items: {
    /** Path relative to album.json, e.g. "media/IMG-20240512-WA0001.jpg". */
    file: string;
    type: "image" | "video";
    sender?: string;
    date: string;
    time: string;
    caption: string;
    confidence?: AlbumItem["confidence"];
  }[];
  /** How dates are shown; absent in albums exported before it existed. */
  dateFormat?: DateFormatId;
  timeFormat?: TimeFormatId;
};
