import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent as ChatDragEvent } from "react";
import type { AlbumFilter, AlbumItem, Language, MediaFile, VisibleFields } from "./types";
import { deriveAlbumNameFromZipFilename, getExtension, revokeMediaUrls, ZipImportError } from "./lib/zipUtils";
import { readImport, type ImportInput } from "./lib/importFiles";
import {
  DEFAULT_DATE_FORMAT,
  DEFAULT_TIME_FORMAT,
  createDateFormatter,
  createTimeFormatter,
  detectDateOrder,
  isDateFormatId,
  isTimeFormatId,
  writeRawDate,
  type DateFormatId,
  type TimeFormatId,
} from "./lib/dateFormat";
import { extractGroupName, parseWhatsAppChat } from "./lib/parseWhatsAppChat";
import { buildAlbumItems } from "./lib/buildAlbumItems";
import { t, isRtl, type TranslationKey } from "./lib/i18n";
import { Landing } from "./components/Landing";
import { AlbumPreview } from "./components/AlbumPreview";
import { Sidebar } from "./components/Sidebar";
import { ExportActions } from "./components/ExportActions";
import { IconClose, IconDownload, IconPlus, IconTrash, IconTune } from "./components/Icons";
import {
  filterAlbumItems,
  isOriginalOrder,
  moveItem,
  moveItemStep,
  restoreOriginalOrder,
  type DropPosition,
} from "./lib/albumItems";
import "./styles.css";

type Status = "idle" | "loading" | "ready" | "error";

type UndoState = {
  previousItems: AlbumItem[];
  count: number;
};

const UNDO_TIMEOUT_MS = 8000;
const NOTICE_TIMEOUT_MS = 5000;

// Formats browsers can show and that can go into the exports. HEIC/HEIF
// only displays in Safari, so it is left out.
const ADDABLE_IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "avif", "bmp"];
const ADDABLE_VIDEO_EXTENSIONS = ["mp4", "mov", "webm", "m4v"];

function mediaTypeForUpload(file: File): "image" | "video" | null {
  const ext = getExtension(file.name);
  if (ADDABLE_IMAGE_EXTENSIONS.includes(ext) || (file.type.startsWith("image/") && !/hei[cf]/i.test(file.type))) {
    return ext === "heic" || ext === "heif" ? null : "image";
  }
  if (ADDABLE_VIDEO_EXTENSIONS.includes(ext) || file.type.startsWith("video/")) return "video";
  return null;
}

/** The file's own date and time, written the way this album's chat writes them. */
function formatFileDate(timestamp: number, order: ReturnType<typeof detectDateOrder>): { date: string; time: string } {
  const d = new Date(timestamp || Date.now());
  const pad = (n: number) => String(n).padStart(2, "0");
  return { date: writeRawDate(d, order), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

const DATE_FORMAT_STORAGE_KEY = "chat-album:date-format";
const TIME_FORMAT_STORAGE_KEY = "chat-album:time-format";

function loadSetting<T>(key: string, isValid: (value: unknown) => value is T, fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    return isValid(saved) ? saved : fallback;
  } catch {
    return fallback;
  }
}

function saveSetting(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode); the choice still applies now.
  }
}
const DEFAULT_VISIBLE_FIELDS: VisibleFields = { date: true, time: true, sender: true, caption: true };

const FILTERS: { value: AlbumFilter; labelKey: TranslationKey }[] = [
  { value: "all", labelKey: "filterAll" },
  { value: "with-caption", labelKey: "filterWithCaption" },
  { value: "missing-caption", labelKey: "filterMissingCaption" },
];


function App() {
  const [language, setLanguage] = useState<Language>("he");
  const [status, setStatus] = useState<Status>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [albumItems, setAlbumItems] = useState<AlbumItem[]>([]);
  const [albumName, setAlbumName] = useState("");
  const [filter, setFilter] = useState<AlbumFilter>("all");
  const [senderFilter, setSenderFilter] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [undoState, setUndoState] = useState<UndoState | null>(null);
  const [includeVideos, setIncludeVideos] = useState(false);
  const [visibleFields, setVisibleFields] = useState<VisibleFields>(DEFAULT_VISIBLE_FIELDS);
  const [originalOrder, setOriginalOrder] = useState<string[]>([]);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [dateFormat, setDateFormat] = useState<DateFormatId>(() =>
    loadSetting(DATE_FORMAT_STORAGE_KEY, isDateFormatId, DEFAULT_DATE_FORMAT)
  );
  const [timeFormat, setTimeFormat] = useState<TimeFormatId>(() =>
    loadSetting(TIME_FORMAT_STORAGE_KEY, isTimeFormatId, DEFAULT_TIME_FORMAT)
  );
  const [scrollToId, setScrollToId] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);

  const mediaFilesRef = useRef<MediaFile[]>([]);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addInputRef = useRef<HTMLInputElement>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    document.documentElement.dir = isRtl(language) ? "rtl" : "ltr";
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    return () => {
      revokeMediaUrls(mediaFilesRef.current);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  // Selecting items only makes sense for what's currently visible; drop the
  // selection whenever the visible set changes underneath it.
  useEffect(() => {
    setSelectedIds(new Set());
  }, [filter, senderFilter]);

  const rtl = isRtl(language);

  const senders = useMemo(() => {
    const unique = new Set<string>();
    for (const item of albumItems) {
      if (item.sender) unique.add(item.sender);
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b));
  }, [albumItems]);

  const visibleItems = useMemo(
    () => filterAlbumItems(albumItems, filter, senderFilter, includeVideos),
    [albumItems, filter, senderFilter, includeVideos]
  );

  const formatDate = useMemo(
    () => createDateFormatter(albumItems.map((item) => item.dateRaw), dateFormat, language),
    [albumItems, dateFormat, language]
  );

  const formatTime = useMemo(() => createTimeFormatter(timeFormat, language), [timeFormat, language]);

  function handleDateFormatChange(format: DateFormatId) {
    setDateFormat(format);
    saveSetting(DATE_FORMAT_STORAGE_KEY, format);
  }

  function handleTimeFormatChange(format: TimeFormatId) {
    setTimeFormat(format);
    saveSetting(TIME_FORMAT_STORAGE_KEY, format);
  }

  const orderChanged = useMemo(() => !isOriginalOrder(albumItems, originalOrder), [albumItems, originalOrder]);

  const hasVideos = useMemo(() => albumItems.some((item) => item.media.type === "video"), [albumItems]);

  function startAlbum(
    items: AlbumItem[],
    mediaFiles: MediaFile[],
    name: string,
    fields: VisibleFields,
    showVideos: boolean
  ) {
    revokeMediaUrls(mediaFilesRef.current);
    mediaFilesRef.current = mediaFiles;
    setAlbumItems(items);
    setOriginalOrder(items.map((item) => item.id));
    setAlbumName(name);
    setFilter("all");
    setSenderFilter([]);
    setSelectedIds(new Set());
    setIncludeVideos(showVideos);
    setVisibleFields(fields);
    clearUndo();
    setStatus("ready");
  }

  async function handleImport(input: ImportInput) {
    setStatus("loading");
    setErrorMessage(null);
    setProgress(0);

    try {
      const result = await readImport(input, setProgress);

      // A digital album exported earlier: reopen it exactly as it was saved.
      if (result.kind === "album") {
        if (isDateFormatId(result.manifest.dateFormat)) setDateFormat(result.manifest.dateFormat);
        if (isTimeFormatId(result.manifest.timeFormat)) setTimeFormat(result.manifest.timeFormat);
        startAlbum(
          result.items,
          result.mediaFiles,
          result.manifest.title || deriveAlbumNameFromZipFilename(result.name) || t(language, "appTitle"),
          { ...DEFAULT_VISIBLE_FIELDS, ...result.manifest.visibleFields },
          // Videos in a saved album were put there on purpose.
          result.items.some((item) => item.media.type === "video")
        );
        return;
      }

      const { chatText, mediaFiles } = result;
      const imageCount = mediaFiles.filter((media) => media.type === "image").length;
      if (imageCount === 0) {
        revokeMediaUrls(mediaFiles);
        setStatus("error");
        setErrorMessage(t(language, "errorNoMedia"));
        return;
      }

      const messages = parseWhatsAppChat(chatText);
      if (messages.length === 0) {
        revokeMediaUrls(mediaFiles);
        setStatus("error");
        setErrorMessage(t(language, "errorParseFailed"));
        return;
      }

      startAlbum(
        buildAlbumItems(messages, mediaFiles),
        mediaFiles,
        extractGroupName(messages) ?? deriveAlbumNameFromZipFilename(result.name) ?? t(language, "appTitle"),
        DEFAULT_VISIBLE_FIELDS,
        false
      );
    } catch (error) {
      const keyByCode: Record<string, TranslationKey> = {
        "no-chat": "errorNoChat",
        "album-empty": "errorAlbumEmpty",
      };
      setErrorMessage(
        t(language, error instanceof ZipImportError ? keyByCode[error.code] ?? "errorInvalidZip" : "errorParseFailed")
      );
      setStatus("error");
    }
  }

  // ----- Adding photos and videos to an album that is already open -----

  function showNotice(message: string) {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setNotice(message);
    noticeTimerRef.current = setTimeout(() => setNotice(null), NOTICE_TIMEOUT_MS);
  }

  function handleAddMedia(files: File[]) {
    const added: AlbumItem[] = [];
    const newMedia: MediaFile[] = [];
    const dateOrder = detectDateOrder(albumItems.map((item) => item.dateRaw));
    let skipped = 0;
    for (const file of files) {
      const type = mediaTypeForUpload(file);
      if (!type) {
        skipped += 1;
        continue;
      }
      const media: MediaFile = { filename: file.name, blob: file, url: URL.createObjectURL(file), type };
      newMedia.push(media);
      const { date, time } = formatFileDate(file.lastModified, dateOrder);
      added.push({
        id: `added-${Date.now().toString(36)}-${added.length}-${Math.random().toString(36).slice(2, 7)}`,
        media,
        dateRaw: date,
        timeRaw: time,
        caption: "",
        confidence: "high",
      });
    }

    if (added.length > 0) {
      mediaFilesRef.current = [...mediaFilesRef.current, ...newMedia];
      setAlbumItems((prev) => [...prev, ...added]);
      setOriginalOrder((prev) => [...prev, ...added.map((item) => item.id)]);
      // Make sure the new items are actually visible.
      setFilter("all");
      setSenderFilter([]);
      if (added.some((item) => item.media.type === "video")) setIncludeVideos(true);
      setScrollToId(added[0].id);
    }

    const parts: string[] = [];
    if (added.length === 1) parts.push(t(language, "addedOne"));
    else if (added.length > 1) parts.push(`${t(language, "addedPrefix")} ${added.length} ${t(language, "addedSuffix")}`);
    if (skipped > 0) parts.push(t(language, "skippedUnsupported"));
    if (parts.length > 0) showNotice(parts.join(" "));
  }

  useEffect(() => {
    if (!scrollToId) return;
    const frame = requestAnimationFrame(() => {
      document.querySelector(`[data-item-id="${scrollToId}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      setScrollToId(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [scrollToId, albumItems]);

  function handleAddInputChange() {
    const files = addInputRef.current?.files ? Array.from(addInputRef.current.files) : [];
    if (files.length > 0) handleAddMedia(files);
    if (addInputRef.current) addInputRef.current.value = "";
  }

  function handleChatDragOver(event: ChatDragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDropActive(true);
  }

  function handleChatDrop(event: ChatDragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setDropActive(false);
    handleAddMedia(Array.from(event.dataTransfer.files));
  }

  function handleNewImport() {
    revokeMediaUrls(mediaFilesRef.current);
    mediaFilesRef.current = [];
    setAlbumItems([]);
    setOriginalOrder([]);
    setOptionsOpen(false);
    setExportMenuOpen(false);
    setAlbumName("");
    setStatus("idle");
    setErrorMessage(null);
    setFilter("all");
    setSenderFilter([]);
    setExportError(null);
    setSelectedIds(new Set());
    setIncludeVideos(false);
    setVisibleFields(DEFAULT_VISIBLE_FIELDS);
    clearUndo();
  }

  function handleCaptionChange(id: string, caption: string) {
    setAlbumItems((prev) => prev.map((item) => (item.id === id ? { ...item, caption } : item)));
  }

  function handleMove(id: string, targetId: string, position: DropPosition) {
    setAlbumItems((prev) => moveItem(prev, id, targetId, position));
  }

  function handleMoveStep(id: string, direction: -1 | 1) {
    setAlbumItems((prev) => moveItemStep(prev, filterAlbumItems(prev, filter, senderFilter, includeVideos), id, direction));
  }

  function handleResetOrder() {
    setAlbumItems((prev) => restoreOriginalOrder(prev, originalOrder));
  }

  const closeOptions = useCallback(() => setOptionsOpen(false), []);

  function handleToggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function handleToggleField(field: keyof VisibleFields) {
    setVisibleFields((prev) => ({ ...prev, [field]: !prev[field] }));
  }

  function handleToggleSender(sender: string) {
    setSenderFilter((prev) => (prev.includes(sender) ? prev.filter((s) => s !== sender) : [...prev, sender]));
  }

  function clearUndo() {
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoState(null);
  }

  function handleDeleteSelected() {
    if (selectedIds.size === 0) return;

    setUndoState({ previousItems: albumItems, count: selectedIds.size });
    setAlbumItems((prev) => prev.filter((item) => !selectedIds.has(item.id)));
    setSelectedIds(new Set());

    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => setUndoState(null), UNDO_TIMEOUT_MS);
  }

  function handleUndo() {
    if (!undoState) return;
    setAlbumItems(undoState.previousItems);
    clearUndo();
  }

  const exportTitle = albumName || t(language, "appTitle");

  function documentLabels() {
    return {
      photoCount: t(language, "photoCount"),
      videoLabel: t(language, "videoLabel"),
      openVideo: t(language, "openVideo"),
      videoFolderNote: t(language, "videoFolderNote"),
    };
  }

  async function runExport(task: () => Promise<void>) {
    setExportMenuOpen(false);
    setExporting(true);
    setExportError(null);
    try {
      await task();
    } catch {
      setExportError(t(language, "exportError"));
    } finally {
      setExporting(false);
    }
  }

  function handleExportDigitalAlbum() {
    return runExport(async () => {
      const { exportDigitalAlbum } = await import("./lib/exportDigitalAlbum");
      await exportDigitalAlbum(visibleItems, {
        title: exportTitle,
        rtl,
        language,
        visibleFields,
        labels: {
          photoCount: t(language, "photoCount"),
          videoLabel: t(language, "videoLabel"),
          openPhoto: t(language, "openPhoto"),
          playVideo: t(language, "playVideo"),
          close: t(language, "closeLightbox"),
          previous: t(language, "previousPhoto"),
          next: t(language, "nextPhoto"),
          of: t(language, "of"),
          hint: t(language, "albumHint"),
          editAlbum: t(language, "editAlbum"),
          editTitle: t(language, "editTitle"),
          editStep1: t(language, "editStep1"),
          editStep2: t(language, "editStep2"),
          editStep3: t(language, "editStep3"),
          editNote: t(language, "editNote"),
          openEditor: t(language, "openEditor"),
        },
        editorUrl: new URL(import.meta.env.BASE_URL, window.location.origin).href,
        formatDate,
        dateFormat,
        formatTime,
        timeFormat,
      });
    });
  }

  function handleExportWord() {
    return runExport(async () => {
      const { exportAlbumAsWord } = await import("./lib/exportWord");
      await exportAlbumAsWord(visibleItems, { title: exportTitle, rtl, visibleFields, labels: documentLabels(), formatDate, formatTime });
    });
  }

  function handleExportPowerPoint() {
    return runExport(async () => {
      const { exportAlbumAsPowerPoint } = await import("./lib/exportPowerPoint");
      await exportAlbumAsPowerPoint(visibleItems, { title: exportTitle, rtl, visibleFields, labels: documentLabels(), formatDate, formatTime });
    });
  }

  const showImporter = status === "idle" || status === "loading" || status === "error";
  const ready = status === "ready";
  const selecting = ready && selectedIds.size > 0;

  return (
    <div className="app">
      <header className={`appbar no-print${selecting ? " appbar--selecting" : ""}`}>
        {selecting ? (
          <>
            <button
              type="button"
              className="icon-button icon-button--on-bar"
              onClick={() => setSelectedIds(new Set())}
              aria-label={t(language, "clearSelection")}
            >
              <IconClose />
            </button>
            <p className="appbar__title">
              {selectedIds.size} {t(language, "selectedCount")}
            </p>
            <button
              type="button"
              className="icon-button icon-button--on-bar"
              onClick={handleDeleteSelected}
              aria-label={t(language, "deleteSelected")}
              title={t(language, "deleteSelected")}
            >
              <IconTrash />
            </button>
          </>
        ) : (
          <>
            <img className="appbar__icon" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={36} height={36} />
            <div className="appbar__titles">
              <h1 className="appbar__title">{ready ? albumName : t(language, "appTitle")}</h1>
              <p className="appbar__subtitle">
                {ready
                  ? `${t(language, "itemsShown")} ${visibleItems.length} ${t(language, "of")} ${albumItems.length} ${t(language, "photoCount")}`
                  : t(language, "tagline")}
              </p>
            </div>
            <button
              type="button"
              className="appbar__lang"
              onClick={() => setLanguage(language === "he" ? "en" : "he")}
              aria-label={t(language, "languageLabel")}
            >
              {language === "he" ? "EN" : "עב"}
            </button>
            {ready && (
              <button
                type="button"
                className="icon-button icon-button--on-bar only-mobile"
                onClick={() => setOptionsOpen(true)}
                aria-label={t(language, "albumOptions")}
                aria-expanded={optionsOpen}
                aria-controls="album-options"
              >
                <IconTune />
              </button>
            )}
          </>
        )}
      </header>

      {showImporter && (
        <Landing
          language={language}
          loading={status === "loading"}
          progress={progress}
          errorMessage={status === "error" ? errorMessage : null}
          onImport={handleImport}
        />
      )}

      {ready && (
        <div className="workspace">
          <Sidebar
            language={language}
            open={optionsOpen}
            onClose={closeOptions}
            senders={senders}
            senderFilter={senderFilter}
            onToggleSender={handleToggleSender}
            onClearSenderFilter={() => setSenderFilter([])}
            hasVideos={hasVideos}
            includeVideos={includeVideos}
            onIncludeVideosChange={setIncludeVideos}
            visibleFields={visibleFields}
            onToggleField={handleToggleField}
            dateFormat={dateFormat}
            onDateFormatChange={handleDateFormatChange}
            sampleDate={albumItems.find((item) => item.dateRaw)?.dateRaw ?? ""}
            dateSamples={albumItems.map((item) => item.dateRaw)}
            timeFormat={timeFormat}
            onTimeFormatChange={handleTimeFormatChange}
            sampleTime={albumItems.find((item) => item.timeRaw)?.timeRaw ?? ""}
            orderChanged={orderChanged}
            onResetOrder={handleResetOrder}
            onNewImport={handleNewImport}
            onAddMedia={() => {
              setOptionsOpen(false);
              addInputRef.current?.click();
            }}
            exporting={exporting}
            exportError={exportError}
            onExportDigitalAlbum={handleExportDigitalAlbum}
            onExportWord={handleExportWord}
            onExportPowerPoint={handleExportPowerPoint}
          />

          <main
            className={`chat${dropActive ? " chat--drop" : ""}`}
            onDragOver={handleChatDragOver}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropActive(false);
            }}
            onDrop={handleChatDrop}
          >
            {dropActive && (
              <div className="drop-overlay no-print" aria-hidden="true">
                <span>{t(language, "dropToAdd")}</span>
              </div>
            )}
            <input
              ref={addInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              className="visually-hidden"
              onChange={handleAddInputChange}
              tabIndex={-1}
              aria-hidden="true"
            />
            <div className="chip-bar no-print" role="group">
              {FILTERS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`chip${filter === option.value ? " chip--active" : ""}`}
                  aria-pressed={filter === option.value}
                  onClick={() => setFilter(option.value)}
                >
                  {t(language, option.labelKey)}
                </button>
              ))}
            </div>

            <div className="chat__content">
              <AlbumPreview
                items={visibleItems}
                visibleFields={visibleFields}
                formatDate={formatDate}
                formatTime={formatTime}
                language={language}
                selectedIds={selectedIds}
                onCaptionChange={handleCaptionChange}
                onToggleSelect={handleToggleSelect}
                onMove={handleMove}
                onMoveStep={handleMoveStep}
              />
            </div>
          </main>

          <div className="fab-wrap no-print only-mobile">
            {exportMenuOpen && (
              <>
                <div className="fab-menu__backdrop" onClick={() => setExportMenuOpen(false)} aria-hidden="true" />
                <div className="fab-menu" id="export-menu">
                  <button
                    type="button"
                    className="button button--secondary fab-menu__add"
                    onClick={() => {
                      setExportMenuOpen(false);
                      addInputRef.current?.click();
                    }}
                  >
                    <IconPlus />
                    {t(language, "addMediaLong")}
                  </button>
                  <p className="fab-menu__title">{t(language, "exportMenu")}</p>
                  <ExportActions
                    language={language}
                    exporting={exporting}
                    onExportDigitalAlbum={handleExportDigitalAlbum}
                    onExportWord={handleExportWord}
                    onExportPowerPoint={handleExportPowerPoint}
                  />
                </div>
              </>
            )}
            {exportError && !exportMenuOpen && <p className="fab-error error-text">{exportError}</p>}
            <button
              type="button"
              className="fab"
              onClick={() => setExportMenuOpen((open) => !open)}
              aria-label={t(language, "exportMenu")}
              aria-expanded={exportMenuOpen}
              aria-controls="export-menu"
              disabled={exporting}
            >
              {exportMenuOpen ? <IconClose /> : <IconDownload />}
            </button>
          </div>
        </div>
      )}

      {notice && !undoState && (
        <div className="snackbar no-print" role="status">
          <span>{notice}</span>
          <button
            type="button"
            className="snackbar__action"
            onClick={() => setNotice(null)}
            aria-label={t(language, "closeLightbox")}
          >
            <IconClose width={18} height={18} />
          </button>
        </div>
      )}

      {undoState && (
        <div className="snackbar no-print" role="status">
          <span>
            {t(language, "deletedMessagePrefix")} {undoState.count} {t(language, "photoCount")}
          </span>
          <button type="button" className="snackbar__action" onClick={handleUndo}>
            {t(language, "undo")}
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
