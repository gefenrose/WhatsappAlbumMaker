import type { Language } from "../types";

/** How dates are shown in the album and in every export. Patterns use the
 * familiar tokens: d/dd day, M/MM month, MMMM month name, yy/yyyy year,
 * dddd weekday name. "original" keeps the chat's own text. */
export type DateFormatId =
  | "original"
  | "dd/MM/yyyy"
  | "dd/MM/yy"
  | "d.M.yyyy"
  | "dd.MM.yy"
  | "yyyy-MM-dd"
  | "MM/dd/yyyy"
  | "d MMMM yyyy"
  | "dddd, dd/MM/yyyy"
  | "dddd, d MMMM yyyy";

export const DATE_FORMATS: DateFormatId[] = [
  "original",
  "dd/MM/yyyy",
  "dd/MM/yy",
  "d.M.yyyy",
  "dd.MM.yy",
  "yyyy-MM-dd",
  "MM/dd/yyyy",
  "d MMMM yyyy",
  "dddd, dd/MM/yyyy",
  "dddd, d MMMM yyyy",
];

export const DEFAULT_DATE_FORMAT: DateFormatId = "original";

export function isDateFormatId(value: unknown): value is DateFormatId {
  return typeof value === "string" && (DATE_FORMATS as string[]).includes(value);
}

/** The order of day, month and year in the chat's own dates. */
export type DateOrder = "DMY" | "MDY" | "YMD";

function rawParts(raw: string): number[] | null {
  const parts = raw.trim().split(/[./-]/).map((part) => Number.parseInt(part, 10));
  return parts.length === 3 && parts.every((part) => Number.isFinite(part)) ? parts : null;
}

/**
 * WhatsApp writes dates in the phone's regional order. A single date such as
 * 05/06/2024 is ambiguous, so look across the whole album: a first number
 * above 12 can only be a day, a second number above 12 can only be a day too.
 * Without any such clue, day-first (as in Israel and most of the world) wins.
 */
export function detectDateOrder(raws: string[]): DateOrder {
  let dayFirst = false;
  let monthFirst = false;
  for (const raw of raws) {
    const parts = rawParts(raw);
    if (!parts) continue;
    if (parts[0] > 31) return "YMD";
    if (parts[0] > 12) dayFirst = true;
    if (parts[1] > 12) monthFirst = true;
  }
  if (monthFirst && !dayFirst) return "MDY";
  return "DMY";
}

export function parseRawDate(raw: string, order: DateOrder): Date | null {
  const parts = rawParts(raw);
  if (!parts) return null;
  let [day, month, year] = parts;
  if (order === "MDY") [month, day, year] = parts;
  if (order === "YMD") [year, month, day] = parts;
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  // Reject roll-overs such as 31/02.
  return date.getMonth() === month - 1 ? date : null;
}

/** Writes a date in the chat's own order, for items added from files. */
export function writeRawDate(date: Date, order: DateOrder): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const d = pad(date.getDate());
  const m = pad(date.getMonth() + 1);
  const y = String(date.getFullYear());
  if (order === "MDY") return `${m}/${d}/${y}`;
  if (order === "YMD") return `${y}-${m}-${d}`;
  return `${d}/${m}/${y}`;
}

const LOCALES: Record<Language, string> = { he: "he-IL", en: "en-GB" };

export function formatDateWith(date: Date, format: DateFormatId, language: Language): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const d = date.getDate();
  const m = date.getMonth() + 1;
  const y = date.getFullYear();
  const locale = LOCALES[language];
  const weekday = () => new Intl.DateTimeFormat(locale, { weekday: "long" }).format(date);
  const longDate = () => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).format(date);

  switch (format) {
    case "dd/MM/yyyy":
      return `${pad(d)}/${pad(m)}/${y}`;
    case "dd/MM/yy":
      return `${pad(d)}/${pad(m)}/${String(y).slice(-2)}`;
    case "d.M.yyyy":
      return `${d}.${m}.${y}`;
    case "dd.MM.yy":
      return `${pad(d)}.${pad(m)}.${String(y).slice(-2)}`;
    case "yyyy-MM-dd":
      return `${y}-${pad(m)}-${pad(d)}`;
    case "MM/dd/yyyy":
      return `${pad(m)}/${pad(d)}/${y}`;
    case "d MMMM yyyy":
      return longDate();
    case "dddd, dd/MM/yyyy":
      return `${weekday()}, ${pad(d)}/${pad(m)}/${y}`;
    case "dddd, d MMMM yyyy":
      return `${weekday()}, ${longDate()}`;
    default:
      return "";
  }
}

export type DateFormatter = (raw: string) => string;

/** A formatter for one album: dates it can't read are shown as written. */
export function createDateFormatter(raws: string[], format: DateFormatId, language: Language): DateFormatter {
  if (format === "original") return (raw) => raw;
  const order = detectDateOrder(raws);
  const cache = new Map<string, string>();
  return (raw) => {
    if (!raw) return raw;
    let formatted = cache.get(raw);
    if (formatted === undefined) {
      const date = parseRawDate(raw, order);
      formatted = date ? formatDateWith(date, format, language) : raw;
      cache.set(raw, formatted);
    }
    return formatted;
  };
}

// ----- Time -----

/** How times are shown. HH = 24-hour, h = 12-hour, a = AM/PM (in Hebrew:
 * לפנה״צ/אחה״צ), ss = seconds (shown only when the chat recorded them). */
export type TimeFormatId = "original" | "HH:mm" | "H:mm" | "HH:mm:ss" | "h:mm a" | "hh:mm a";

export const TIME_FORMATS: TimeFormatId[] = ["original", "HH:mm", "H:mm", "HH:mm:ss", "h:mm a", "hh:mm a"];

export const DEFAULT_TIME_FORMAT: TimeFormatId = "original";

export function isTimeFormatId(value: unknown): value is TimeFormatId {
  return typeof value === "string" && (TIME_FORMATS as string[]).includes(value);
}

type ParsedTime = { hours: number; minutes: number; seconds: number | null };

/** Reads "18:43", "18:43:20", "6:43 PM", "6:43 p.m." (any spacing). */
export function parseRawTime(raw: string): ParsedTime | null {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp])?\.?\s*[Mm]?\.?$/);
  if (!match) return null;
  let hours = Number.parseInt(match[1], 10);
  const minutes = Number.parseInt(match[2], 10);
  const seconds = match[3] ? Number.parseInt(match[3], 10) : null;
  const meridiem = match[4]?.toLowerCase();
  if (meridiem === "p" && hours < 12) hours += 12;
  if (meridiem === "a" && hours === 12) hours = 0;
  if (hours > 23 || minutes > 59 || (seconds !== null && seconds > 59)) return null;
  return { hours, minutes, seconds };
}

export function formatTimeWith(time: ParsedTime, format: TimeFormatId, language: Language): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const { hours, minutes, seconds } = time;
  switch (format) {
    case "HH:mm":
      return `${pad(hours)}:${pad(minutes)}`;
    case "H:mm":
      return `${hours}:${pad(minutes)}`;
    case "HH:mm:ss":
      // Android exports have no seconds; inventing ":00" would be wrong.
      return seconds === null ? `${pad(hours)}:${pad(minutes)}` : `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    case "h:mm a":
    case "hh:mm a": {
      // Spelled out rather than left to Intl, whose Hebrew data says "PM".
      const hour12 = hours % 12 === 0 ? 12 : hours % 12;
      const hour = format === "hh:mm a" ? pad(hour12) : String(hour12);
      const marker = language === "he" ? (hours < 12 ? "לפנה״צ" : "אחה״צ") : hours < 12 ? "AM" : "PM";
      return `${hour}:${pad(minutes)} ${marker}`;
    }
    default:
      return "";
  }
}

export type TimeFormatter = (raw: string) => string;

export function createTimeFormatter(format: TimeFormatId, language: Language): TimeFormatter {
  if (format === "original") return (raw) => raw;
  const cache = new Map<string, string>();
  return (raw) => {
    if (!raw) return raw;
    let formatted = cache.get(raw);
    if (formatted === undefined) {
      const time = parseRawTime(raw);
      formatted = time ? formatTimeWith(time, format, language) : raw;
      cache.set(raw, formatted);
    }
    return formatted;
  };
}
