import JSZip from "jszip";
import appIcon from "../../public/favicon.svg?raw";
import type { AlbumItem, AlbumManifest, Language, VisibleFields } from "../types";
import type { DateFormatId, DateFormatter, TimeFormatId, TimeFormatter } from "./dateFormat";
import { sanitizeDownloadFilename, sanitizeMediaFilename, uniqueFilename } from "./filenames";
import { senderColor } from "./senderColor";
import { downloadBlob, itemText } from "./exportShared";

export type DigitalAlbumLabels = {
  photoCount: string;
  videoLabel: string;
  openPhoto: string;
  playVideo: string;
  close: string;
  previous: string;
  next: string;
  of: string;
  hint: string;
  editAlbum: string;
  editTitle: string;
  editStep1: string;
  editStep2: string;
  editStep3: string;
  editNote: string;
  openEditor: string;
};

type ViewerEntry = {
  type: "image" | "video";
  src: string;
  sender: string;
  color: string;
  dateTime: string;
  caption: string;
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Embeds data as JSON for the viewer script, guarding against a caption
 * containing a literal "</script>" from breaking out of the tag. */
function serializeForInlineScript(value: unknown): string {
  // U+2028/U+2029 are valid in JSON but end a line inside a <script>.
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

const PLAY_ICON =
  '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13l10.5-6.5z"/></svg>';

/** `entry.dateTime` holds just the time here: the date sits in the day separator. */
function renderCard(entry: ViewerEntry, index: number, labels: DigitalAlbumLabels): string {
  const media =
    entry.type === "video"
      ? `<video class="thumb" src="${entry.src}#t=0.5" preload="metadata" muted playsinline></video><span class="play">${PLAY_ICON}</span>`
      : `<img class="thumb" src="${entry.src}" alt="${escapeHtml(entry.caption || entry.sender || labels.openPhoto)}" loading="lazy" />`;
  const meta = entry.dateTime;
  const label = entry.type === "video" ? labels.playVideo : labels.openPhoto;

  return `
      <article class="bubble">
        ${entry.sender ? `<p class="sender" dir="auto" style="color:${entry.color}">${escapeHtml(entry.sender)}</p>` : ""}
        <button type="button" class="media" data-index="${index}" aria-label="${escapeHtml(label)}">${media}${
          !entry.caption && meta ? `<span class="meta meta--overlay">${escapeHtml(meta)}</span>` : ""
        }</button>
        ${
          entry.caption
            ? `<p class="caption" dir="auto">${escapeHtml(entry.caption)}</p>${meta ? `<p class="meta">${escapeHtml(meta)}</p>` : ""}`
            : ""
        }
      </article>`;
}

function buildHtmlDocument(options: {
  title: string;
  rtl: boolean;
  language: Language;
  subtitle: string;
  bodyHtml: string;
  entries: ViewerEntry[];
  labels: DigitalAlbumLabels;
  editorUrl: string;
}): string {
  const { title, rtl, language, subtitle, bodyHtml, entries, labels, editorUrl } = options;
  return `<!doctype html>
<html lang="${language}" dir="${rtl ? "rtl" : "ltr"}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="theme-color" content="#008069" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#202c33" media="(prefers-color-scheme: dark)" />
<title>${escapeHtml(title)}</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(appIcon.trim())}" />
<style>
  :root {
    color-scheme: light dark;
    --bar: #008069; --bar-text: #fff; --chat: #efeae2; --dots: rgba(84,101,111,.07);
    --bubble: #fff; --text: #111b21; --muted: #667781; --pill: #fff; --hint-bg: #ffeecd; --hint-text: #54656f;
    --accent: #00a884; --shadow: 0 1px .5px rgba(11,20,26,.13);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bar: #202c33; --bar-text: #e9edef; --chat: #0b141a; --dots: rgba(233,237,239,.035);
      --bubble: #202c33; --text: #e9edef; --muted: #8696a0; --pill: #182229; --hint-bg: #182229; --hint-text: #ffd279;
      --shadow: 0 1px .5px rgba(0,0,0,.35);
    }
  }
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    margin: 0; min-height: 100svh; color: var(--text); font-size: 16px; line-height: 1.45;
    font-family: "Segoe UI", "Helvetica Neue", Helvetica, "Noto Sans Hebrew", "Arial Hebrew", Arial, sans-serif;
    background-color: var(--chat);
    background-image: radial-gradient(var(--dots) 1.2px, transparent 1.2px); background-size: 22px 22px;
    -webkit-font-smoothing: antialiased;
  }
  button { font: inherit; color: inherit; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  header {
    position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 12px;
    min-height: 60px; padding: 8px 20px; padding-top: max(8px, env(safe-area-inset-top));
    background: var(--bar); color: var(--bar-text);
  }
  .header__titles { flex: 1; min-width: 0; }
  .edit-btn {
    flex: none; display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 6px 14px;
    border: 1px solid rgba(255,255,255,.45); border-radius: 999px; background: transparent; color: var(--bar-text);
    font-size: .9rem; font-weight: 600; cursor: pointer;
  }
  .edit-btn:hover { background: rgba(255,255,255,.12); }
  .edit-dialog {
    width: min(440px, calc(100vw - 32px)); padding: 22px; border: 0; border-radius: 16px;
    background: var(--bubble); color: var(--text); box-shadow: 0 10px 40px rgba(11,20,26,.35);
  }
  .edit-dialog::backdrop { background: rgba(11,20,26,.5); }
  .edit-dialog h2 { margin: 0 0 12px; font-size: 1.15rem; }
  .edit-dialog ol { margin: 0; padding-inline-start: 22px; display: flex; flex-direction: column; gap: 8px; line-height: 1.5; }
  .edit-dialog__note { margin: 14px 0 0; color: var(--muted); font-size: .9rem; }
  .edit-dialog__actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 9px 20px;
    border: 1px solid rgba(134,150,160,.4); border-radius: 999px; background: transparent; color: inherit;
    font-size: .95rem; font-weight: 600; text-decoration: none; cursor: pointer;
  }
  .btn--primary { border-color: transparent; background: #008069; color: #fff; }
  .btn--primary:hover { background: #017561; }
  h1 { margin: 0; text-align: start; font-size: 1.2rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .subtitle { margin: 0; font-size: .85rem; opacity: .85; }
  main { max-width: 1400px; margin: 0 auto; padding: 14px 14px 48px; }
  .hint {
    display: table; max-width: 520px; margin: 4px auto 14px; padding: 6px 12px; border-radius: 8px; text-align: center;
    background: var(--hint-bg); color: var(--hint-text); font-size: .85rem; box-shadow: var(--shadow);
  }
  .grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px 22px; align-items: start; padding-inline-start: 8px; }
  @media (min-width: 700px) { .grid { grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); } }
  .day { grid-column: 1 / -1; display: flex; justify-content: center; margin: 6px 0 2px; }
  .day span { padding: 5px 12px; border-radius: 8px; background: var(--pill); color: var(--muted); font-size: .85rem; box-shadow: var(--shadow); }
  .bubble {
    position: relative; width: min(100%, 480px); justify-self: start; padding: 4px;
    border-radius: 0 10px 10px 10px; background: var(--bubble); box-shadow: var(--shadow);
  }
  @media (min-width: 700px) { .bubble { width: auto; justify-self: stretch; } }
  [dir="rtl"] .bubble { border-radius: 10px 0 10px 10px; }
  .bubble::before {
    content: ""; position: absolute; top: 0; inset-inline-start: -8px; width: 8px; height: 13px;
    background: inherit; clip-path: polygon(0 0, 100% 0, 100% 100%);
  }
  [dir="rtl"] .bubble::before { clip-path: polygon(0 0, 100% 0, 0 100%); }
  .sender { margin: 2px 6px 4px; font-size: .92rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .media {
    position: relative; display: block; width: 100%; aspect-ratio: 4 / 3; padding: 0; border: 0; border-radius: 7px;
    overflow: hidden; background: #000; cursor: zoom-in;
  }
  .thumb { display: block; width: 100%; height: 100%; object-fit: cover; pointer-events: none; transition: transform .25s ease; }
  @media (hover: hover) { .media:hover .thumb { transform: scale(1.03); } }
  .play {
    position: absolute; top: 50%; left: 50%; width: 58px; height: 58px; margin: -29px 0 0 -29px;
    display: grid; place-items: center; border-radius: 50%; background: rgba(11,20,26,.55); color: #fff;
  }
  .caption { margin: 6px 6px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .meta { margin: 2px 6px 2px; text-align: end; color: var(--muted); font-size: .75rem; }
  .meta--overlay { position: absolute; bottom: 6px; inset-inline-end: 8px; margin: 0; color: #fff; text-shadow: 0 1px 2px rgba(0,0,0,.6); }

  /* Full-screen viewer */
  .viewer {
    position: fixed; inset: 0; z-index: 50; display: none; flex-direction: column;
    background: #0b141a; color: #e9edef; touch-action: pan-y;
  }
  .viewer.is-open { display: flex; }
  .viewer__bar {
    display: flex; align-items: center; gap: 8px; min-height: 60px;
    padding: 6px 8px; padding-top: max(6px, env(safe-area-inset-top)); background: rgba(32,44,51,.92);
  }
  .viewer__who { flex: 1; min-width: 0; }
  .viewer__sender { margin: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .viewer__date { margin: 0; color: #8696a0; font-size: .82rem; }
  .viewer__count { flex: none; padding: 0 8px; color: #8696a0; font-size: .9rem; }
  .icon-btn {
    flex: none; width: 44px; height: 44px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%;
    background: transparent; color: #e9edef; cursor: pointer;
  }
  .icon-btn:hover { background: rgba(134,150,160,.22); }
  .viewer__stage { position: relative; flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 12px; }
  .viewer__media { width: 100%; height: 100%; object-fit: contain; user-select: none; -webkit-user-drag: none; }
  .viewer__nav { position: absolute; top: 50%; transform: translateY(-50%); background: rgba(32,44,51,.85); width: 48px; height: 48px; }
  .viewer__nav[hidden] { display: none; }
  .viewer__nav--prev { inset-inline-start: 12px; }
  .viewer__nav--next { inset-inline-end: 12px; }
  [dir="rtl"] .viewer__nav svg { transform: scaleX(-1); }
  @media (max-width: 699px) { .viewer__nav { width: 40px; height: 40px; background: rgba(32,44,51,.6); } .viewer__nav--prev { inset-inline-start: 6px; } .viewer__nav--next { inset-inline-end: 6px; } }
  .viewer__caption {
    max-height: 30svh; overflow-y: auto; margin: 0; padding: 12px 20px; padding-bottom: max(16px, env(safe-area-inset-bottom));
    text-align: center; white-space: pre-wrap; overflow-wrap: anywhere; background: rgba(32,44,51,.92);
  }
  .viewer__caption:empty { display: none; }
  body.viewer-open { overflow: hidden; }
  @media print {
    header { position: static; }
    .hint, .viewer, .play, .edit-btn, .edit-dialog { display: none !important; }
    body { background: #fff; }
    .grid { grid-template-columns: repeat(2, 1fr) !important; }
    .bubble { box-shadow: none; border: 1px solid #ddd; break-inside: avoid; }
  }
</style>
</head>
<body>
  <header>
    <div class="header__titles">
      <h1 dir="auto">${escapeHtml(title)}</h1>
      <p class="subtitle">${escapeHtml(subtitle)}</p>
    </div>
    <button type="button" class="edit-btn" id="edit-open" aria-haspopup="dialog">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
      ${escapeHtml(labels.editAlbum)}
    </button>
  </header>
  <main>
    <p class="hint">${escapeHtml(labels.hint)}</p>
    <div class="grid">${bodyHtml}
    </div>
  </main>

  <dialog class="edit-dialog" id="edit-dialog" aria-labelledby="edit-title">
    <h2 id="edit-title">${escapeHtml(labels.editTitle)}</h2>
    <ol>
      <li>${escapeHtml(labels.editStep1)}</li>
      <li>${escapeHtml(labels.editStep2)}</li>
      <li>${escapeHtml(labels.editStep3)}</li>
    </ol>
    <p class="edit-dialog__note">${escapeHtml(labels.editNote)}</p>
    <div class="edit-dialog__actions">
      <a class="btn btn--primary" href="${escapeHtml(editorUrl)}" target="_blank" rel="noopener">${escapeHtml(labels.openEditor)}</a>
      <button type="button" class="btn" id="edit-close">${escapeHtml(labels.close)}</button>
    </div>
  </dialog>

  <div class="viewer" id="viewer" role="dialog" aria-modal="true" aria-labelledby="viewer-sender">
    <div class="viewer__bar">
      <button type="button" class="icon-btn" id="viewer-close" aria-label="${escapeHtml(labels.close)}">
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      </button>
      <div class="viewer__who">
        <p class="viewer__sender" id="viewer-sender" dir="auto"></p>
        <p class="viewer__date" id="viewer-date"></p>
      </div>
      <span class="viewer__count" id="viewer-count" aria-live="polite"></span>
    </div>
    <div class="viewer__stage" id="viewer-stage">
      <button type="button" class="icon-btn viewer__nav viewer__nav--prev" id="viewer-prev" aria-label="${escapeHtml(labels.previous)}">
        <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <button type="button" class="icon-btn viewer__nav viewer__nav--next" id="viewer-next" aria-label="${escapeHtml(labels.next)}">
        <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </div>
    <p class="viewer__caption" id="viewer-caption" dir="auto"></p>
  </div>

  <script>
  (function () {
    var isRtl = ${rtl ? "true" : "false"};
    var items = ${serializeForInlineScript(entries)};
    var ofLabel = ${serializeForInlineScript(labels.of)};
    var viewer = document.getElementById("viewer");
    var stage = document.getElementById("viewer-stage");
    var senderEl = document.getElementById("viewer-sender");
    var dateEl = document.getElementById("viewer-date");
    var countEl = document.getElementById("viewer-count");
    var captionEl = document.getElementById("viewer-caption");
    var closeBtn = document.getElementById("viewer-close");
    var prevBtn = document.getElementById("viewer-prev");
    var nextBtn = document.getElementById("viewer-next");
    var current = -1;
    var mediaEl = null;
    var returnFocus = null;
    var pushedHistory = false;

    function render() {
      var item = items[current];
      if (mediaEl) { if (mediaEl.pause) mediaEl.pause(); mediaEl.remove(); }
      if (item.type === "video") {
        mediaEl = document.createElement("video");
        mediaEl.controls = true;
        mediaEl.autoplay = true;
        mediaEl.playsInline = true;
      } else {
        mediaEl = document.createElement("img");
        mediaEl.alt = item.caption || item.sender || "";
        mediaEl.draggable = false;
      }
      mediaEl.className = "viewer__media";
      mediaEl.src = item.src;
      stage.insertBefore(mediaEl, nextBtn);
      senderEl.textContent = item.sender;
      senderEl.style.color = item.sender ? item.color : "";
      dateEl.textContent = item.dateTime;
      captionEl.textContent = item.caption;
      countEl.textContent = items.length > 1 ? (current + 1) + " " + ofLabel + " " + items.length : "";
      prevBtn.hidden = current <= 0;
      nextBtn.hidden = current >= items.length - 1;
      // Warm up the neighbours so swiping feels instant.
      [current - 1, current + 1].forEach(function (i) {
        if (items[i] && items[i].type === "image") { var pre = new Image(); pre.src = items[i].src; }
      });
    }

    function open(index) {
      var wasOpen = viewer.classList.contains("is-open");
      current = index;
      render();
      if (wasOpen) return;
      returnFocus = document.activeElement;
      viewer.classList.add("is-open");
      document.body.classList.add("viewer-open");
      closeBtn.focus();
      // Let the phone's back button close the viewer instead of leaving the album.
      try { history.pushState({ albumViewer: true }, ""); pushedHistory = true; } catch (e) { pushedHistory = false; }
    }

    function close(fromHistory) {
      if (!viewer.classList.contains("is-open")) return;
      if (mediaEl) { if (mediaEl.pause) mediaEl.pause(); mediaEl.remove(); mediaEl = null; }
      viewer.classList.remove("is-open");
      document.body.classList.remove("viewer-open");
      if (returnFocus && returnFocus.focus) returnFocus.focus();
      if (pushedHistory && !fromHistory) { pushedHistory = false; history.back(); }
      pushedHistory = false;
    }

    function step(delta) {
      var target = current + delta;
      if (target >= 0 && target < items.length) open(target);
    }

    var editDialog = document.getElementById("edit-dialog");
    document.getElementById("edit-open").addEventListener("click", function () {
      if (editDialog.showModal) editDialog.showModal(); else editDialog.setAttribute("open", "");
    });
    document.getElementById("edit-close").addEventListener("click", function () { editDialog.close(); });
    editDialog.addEventListener("click", function (event) { if (event.target === editDialog) editDialog.close(); });

    document.querySelectorAll("[data-index]").forEach(function (el) {
      el.addEventListener("click", function () { open(Number(el.getAttribute("data-index"))); });
    });
    closeBtn.addEventListener("click", function () { close(false); });
    prevBtn.addEventListener("click", function () { step(-1); });
    nextBtn.addEventListener("click", function () { step(1); });
    stage.addEventListener("click", function (event) { if (event.target === stage) close(false); });
    window.addEventListener("popstate", function () { if (pushedHistory) { pushedHistory = false; close(true); } });

    document.addEventListener("keydown", function (event) {
      if (!viewer.classList.contains("is-open")) return;
      if (event.key === "Escape") close(false);
      // "Next" sits on the left in a right-to-left album, so the arrow keys
      // follow the screen, not a fixed "right means next".
      if (event.key === "ArrowRight") step(isRtl ? -1 : 1);
      if (event.key === "ArrowLeft") step(isRtl ? 1 : -1);
      if (event.key === "Tab") {
        var focusable = Array.prototype.filter.call(viewer.querySelectorAll("button, video"), function (el) {
          return !el.hidden && el.offsetParent !== null;
        });
        var first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });

    // Swipe between items on touch screens.
    var startX = 0, startY = 0, tracking = false;
    stage.addEventListener("touchstart", function (event) {
      if (event.touches.length !== 1) { tracking = false; return; }
      tracking = true; startX = event.touches[0].clientX; startY = event.touches[0].clientY;
    }, { passive: true });
    stage.addEventListener("touchend", function (event) {
      if (!tracking) return;
      tracking = false;
      var dx = event.changedTouches[0].clientX - startX;
      var dy = event.changedTouches[0].clientY - startY;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      var towardsNext = isRtl ? dx > 0 : dx < 0;
      step(towardsNext ? 1 : -1);
    });
  })();
  </script>
</body>
</html>`;
}

export async function exportDigitalAlbum(
  albumItems: AlbumItem[],
  options: {
    title: string;
    rtl: boolean;
    language: Language;
    visibleFields: VisibleFields;
    labels: DigitalAlbumLabels;
    /** Address of this editor, linked from the album's "Edit" button. */
    editorUrl: string;
    formatDate: DateFormatter;
    dateFormat: DateFormatId;
    formatTime: TimeFormatter;
    timeFormat: TimeFormatId;
  }
): Promise<void> {
  const { visibleFields, labels } = options;
  const manifest: AlbumManifest = {
    format: "chat-album",
    version: 1,
    title: options.title,
    language: options.language,
    visibleFields,
    dateFormat: options.dateFormat,
    timeFormat: options.timeFormat,
    items: [],
  };
  const zip = new JSZip();
  const mediaFolder = zip.folder("media");
  if (!mediaFolder) throw new Error("Could not create media folder in zip");

  const usedFilenames = new Set<string>();
  const entries: ViewerEntry[] = [];
  let bodyHtml = "";
  let previousDate: string | null = null;

  albumItems.forEach((item, index) => {
    const filename = uniqueFilename(sanitizeMediaFilename(item.media.filename), usedFilenames);
    mediaFolder.file(filename, item.media.blob);

    const text = itemText(item, visibleFields, options.formatDate, options.formatTime);
    const entry: ViewerEntry = {
      type: item.media.type === "video" ? "video" : "image",
      src: `media/${encodeURIComponent(filename)}`,
      sender: text.sender,
      color: senderColor(item.sender),
      dateTime: text.dateTime,
      caption: text.caption,
    };
    entries.push(entry);
    // The full record, whatever is shown, so the editor can reopen the album as it was.
    manifest.items.push({
      file: `media/${filename}`,
      type: entry.type,
      sender: item.sender,
      date: item.dateRaw,
      time: item.timeRaw,
      caption: item.caption,
      confidence: item.confidence,
    });

    // One date separator per day, like a chat; the bubbles then carry the time.
    if (visibleFields.date && item.dateRaw && item.dateRaw !== previousDate) {
      bodyHtml += `\n      <div class="day"><span>${escapeHtml(options.formatDate(item.dateRaw))}</span></div>`;
    }
    previousDate = item.dateRaw || previousDate;
    const cardEntry = { ...entry, dateTime: visibleFields.time ? options.formatTime(item.timeRaw) : "" };
    bodyHtml += renderCard(cardEntry, index, labels);
  });

  const html = buildHtmlDocument({
    title: options.title,
    rtl: options.rtl,
    language: options.language,
    subtitle: `${albumItems.length} ${labels.photoCount}`,
    bodyHtml,
    entries,
    labels,
    editorUrl: options.editorUrl,
  });
  zip.file("index.html", html);
  zip.file("album.json", JSON.stringify(manifest, null, 2));

  const blob = await zip.generateAsync({ type: "blob" });
  downloadBlob(blob, `${sanitizeDownloadFilename(options.title)}.zip`);
}
