import { useState } from "react";
import type { PointerEvent } from "react";
import type { AlbumItem, Language, VisibleFields } from "../types";
import type { DropPosition } from "../lib/albumItems";
import { t, type TranslationKey } from "../lib/i18n";
import { senderColor } from "../lib/senderColor";
import type { TimeFormatter } from "../lib/dateFormat";
import { CaptionEditor } from "./CaptionEditor";
import { IconChevronEnd, IconChevronStart, IconGrip, IconVideo } from "./Icons";

type AlbumCardProps = {
  item: AlbumItem;
  language: Language;
  selected: boolean;
  visibleFields: VisibleFields;
  formatTime: TimeFormatter;
  canMoveEarlier: boolean;
  canMoveLater: boolean;
  isDragging: boolean;
  dropPosition: DropPosition | null;
  onCaptionChange: (id: string, caption: string) => void;
  onToggleSelect: (id: string) => void;
  onOpenLightbox: (id: string) => void;
  onMoveStep: (id: string, direction: -1 | 1) => void;
  onDragHandlePointerDown: (id: string, event: PointerEvent<HTMLButtonElement>) => void;
};

const CONFIDENCE_LABEL: Record<AlbumItem["confidence"], TranslationKey> = {
  high: "confidenceHigh",
  medium: "confidenceMedium",
  low: "confidenceLow",
};

export function AlbumCard({
  item,
  language,
  selected,
  visibleFields,
  formatTime,
  canMoveEarlier,
  canMoveLater,
  isDragging,
  dropPosition,
  onCaptionChange,
  onToggleSelect,
  onOpenLightbox,
  onMoveStep,
  onDragHandlePointerDown,
}: AlbumCardProps) {
  const [isEditing, setIsEditing] = useState(false);

  // The date is shown once per day in a separator pill above the bubbles,
  // the way a chat groups its messages, so the bubble itself carries the time.
  const meta = visibleFields.time ? formatTime(item.timeRaw) : "";
  const isVideo = item.media.type === "video";

  const classes = [
    "bubble",
    selected ? "bubble--selected" : "",
    isDragging ? "bubble--dragging" : "",
    dropPosition ? `bubble--drop-${dropPosition}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <article className={classes} data-item-id={item.id}>
      {visibleFields.sender && item.sender && (
        <p className="bubble__sender" dir="auto" style={{ color: senderColor(item.sender) }}>
          {item.sender}
        </p>
      )}

      <div className="bubble__media">
        {isVideo ? (
          <>
            <video className="bubble__photo no-print" src={item.media.url} controls preload="metadata" />
            <div className="bubble__video-print-fallback print-only">
              <IconVideo /> {t(language, "videoLabel")}: {item.media.filename}
            </div>
          </>
        ) : (
          <button
            type="button"
            className="bubble__photo-button"
            onClick={() => onOpenLightbox(item.id)}
            aria-label={t(language, "openPhoto")}
          >
            <img
              className="bubble__photo"
              src={item.media.url}
              alt={item.caption || item.media.filename}
              loading="lazy"
              draggable={false}
            />
          </button>
        )}

        <label className="bubble__select no-print">
          <input
            type="checkbox"
            className="round-check"
            checked={selected}
            onChange={() => onToggleSelect(item.id)}
            aria-label={t(language, "selectPhoto")}
          />
        </label>

        {item.confidence !== "high" && (
          <span className={`badge badge--${item.confidence}`}>{t(language, CONFIDENCE_LABEL[item.confidence])}</span>
        )}

        {!visibleFields.caption && meta && <span className="bubble__meta bubble__meta--overlay">{meta}</span>}
      </div>

      {visibleFields.caption && (
        <div className="bubble__body">
          {isEditing ? (
            <CaptionEditor
              value={item.caption}
              language={language}
              onSave={(value) => {
                onCaptionChange(item.id, value);
                setIsEditing(false);
              }}
              onCancel={() => setIsEditing(false)}
            />
          ) : (
            <button
              type="button"
              className="bubble__caption-button"
              onClick={() => setIsEditing(true)}
              aria-label={t(language, "editCaption")}
            >
              <span dir="auto" className={`bubble__caption${item.caption ? "" : " bubble__caption--empty"}`}>
                {item.caption || t(language, "noCaption")}
              </span>
              {meta && <span className="bubble__meta">{meta}</span>}
            </button>
          )}
        </div>
      )}

      <div className="bubble__tools no-print">
        <button
          type="button"
          className="icon-button icon-button--small"
          onClick={() => onMoveStep(item.id, -1)}
          disabled={!canMoveEarlier}
          aria-label={t(language, "moveEarlier")}
          title={t(language, "moveEarlier")}
        >
          <IconChevronStart />
        </button>
        <button
          type="button"
          className="icon-button icon-button--small drag-handle"
          onPointerDown={(event) => onDragHandlePointerDown(item.id, event)}
          aria-label={t(language, "dragToReorder")}
          title={t(language, "dragToReorder")}
        >
          <IconGrip />
        </button>
        <button
          type="button"
          className="icon-button icon-button--small"
          onClick={() => onMoveStep(item.id, 1)}
          disabled={!canMoveLater}
          aria-label={t(language, "moveLater")}
          title={t(language, "moveLater")}
        >
          <IconChevronEnd />
        </button>
      </div>
    </article>
  );
}
