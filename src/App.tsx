import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AlbumFilter, AlbumItem, Language, MediaFile, VisibleFields } from "./types";
import { deriveAlbumNameFromZipFilename, extractWhatsAppZip, revokeMediaUrls, ZipImportError } from "./lib/zipUtils";
import { extractGroupName, parseWhatsAppChat } from "./lib/parseWhatsAppChat";
import { buildAlbumItems } from "./lib/buildAlbumItems";
import { t, isRtl, type TranslationKey } from "./lib/i18n";
import { ZipImporter } from "./components/ZipImporter";
import { AlbumPreview } from "./components/AlbumPreview";
import { Sidebar } from "./components/Sidebar";
import { ExportActions } from "./components/ExportActions";
import { IconClose, IconDownload, IconLock, IconTrash, IconTune } from "./components/Icons";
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
const DEFAULT_VISIBLE_FIELDS: VisibleFields = { date: true, time: true, sender: true, caption: true };

const FILTERS: { value: AlbumFilter; labelKey: TranslationKey }[] = [
  { value: "all", labelKey: "filterAll" },
  { value: "with-caption", labelKey: "filterWithCaption" },
  { value: "missing-caption", labelKey: "filterMissingCaption" },
];

const EXPORT_STEP_KEYS: TranslationKey[] = [
  "exportStep1",
  "exportStep2",
  "exportStep3",
  "exportStep4",
  "exportStep5",
  "exportStep6",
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

  const mediaFilesRef = useRef<MediaFile[]>([]);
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

  const orderChanged = useMemo(() => !isOriginalOrder(albumItems, originalOrder), [albumItems, originalOrder]);

  const hasVideos = useMemo(() => albumItems.some((item) => item.media.type === "video"), [albumItems]);

  async function handleFileSelected(file: File) {
    setStatus("loading");
    setErrorMessage(null);
    setProgress(0);

    try {
      const { chatText, mediaFiles } = await extractWhatsAppZip(file, setProgress);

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

      const items = buildAlbumItems(messages, mediaFiles);

      revokeMediaUrls(mediaFilesRef.current);
      mediaFilesRef.current = mediaFiles;

      setAlbumItems(items);
      setOriginalOrder(items.map((item) => item.id));
      setAlbumName(extractGroupName(messages) ?? deriveAlbumNameFromZipFilename(file.name) ?? t(language, "appTitle"));
      setFilter("all");
      setSenderFilter([]);
      setSelectedIds(new Set());
      setIncludeVideos(false);
      setVisibleFields(DEFAULT_VISIBLE_FIELDS);
      clearUndo();
      setStatus("ready");
    } catch (error) {
      if (error instanceof ZipImportError) {
        const key = error.code === "no-chat" ? "errorNoChat" : "errorInvalidZip";
        setErrorMessage(t(language, key));
      } else {
        setErrorMessage(t(language, "errorParseFailed"));
      }
      setStatus("error");
    }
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
        },
      });
    });
  }

  function handleExportWord() {
    return runExport(async () => {
      const { exportAlbumAsWord } = await import("./lib/exportWord");
      await exportAlbumAsWord(visibleItems, { title: exportTitle, rtl, visibleFields, labels: documentLabels() });
    });
  }

  function handleExportPowerPoint() {
    return runExport(async () => {
      const { exportAlbumAsPowerPoint } = await import("./lib/exportPowerPoint");
      await exportAlbumAsPowerPoint(visibleItems, { title: exportTitle, rtl, visibleFields, labels: documentLabels() });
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
        <main className="landing">
          <div className="landing__card">
            <ZipImporter language={language} onFileSelected={handleFileSelected} disabled={status === "loading"} />
            {status === "loading" && (
              <div className="progress" role="status">
                <p className="status-text">
                  {t(language, "processing")} {progress > 0 ? `${progress}%` : ""}
                </p>
                <div className="progress__track">
                  <div className="progress__bar" style={{ width: `${progress}%` }} />
                </div>
              </div>
            )}
            {status === "error" && errorMessage && <p className="error-text error-text--center">{errorMessage}</p>}
          </div>

          <section className="landing__card export-instructions">
            <h2 className="export-instructions__title">{t(language, "howToExportTitle")}</h2>
            <ol className="export-instructions__list">
              {EXPORT_STEP_KEYS.map((key) => (
                <li key={key}>{t(language, key)}</li>
              ))}
            </ol>
            <p className="export-instructions__note">{t(language, "exportScopeNote")}</p>
          </section>

          <p className="privacy-notice">
            <IconLock width={16} height={16} />
            {t(language, "privacyNotice")}
          </p>
        </main>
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
            orderChanged={orderChanged}
            onResetOrder={handleResetOrder}
            onNewImport={handleNewImport}
            exporting={exporting}
            exportError={exportError}
            onExportDigitalAlbum={handleExportDigitalAlbum}
            onExportWord={handleExportWord}
            onExportPowerPoint={handleExportPowerPoint}
          />

          <main className="chat">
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
