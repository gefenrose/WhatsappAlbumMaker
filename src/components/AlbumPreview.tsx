import { Fragment, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { AlbumItem, Language, VisibleFields } from "../types";
import type { DropPosition } from "../lib/albumItems";
import { t } from "../lib/i18n";
import type { DateFormatter, TimeFormatter } from "../lib/dateFormat";
import { AlbumCard } from "./AlbumCard";
import { Lightbox } from "./Lightbox";

type AlbumPreviewProps = {
  items: AlbumItem[];
  visibleFields: VisibleFields;
  formatDate: DateFormatter;
  formatTime: TimeFormatter;
  language: Language;
  selectedIds: Set<string>;
  onCaptionChange: (id: string, caption: string) => void;
  onToggleSelect: (id: string) => void;
  onMove: (id: string, targetId: string, position: DropPosition) => void;
  onMoveStep: (id: string, direction: -1 | 1) => void;
};

type DragState = {
  id: string;
  overId: string | null;
  position: DropPosition;
};

const AUTO_SCROLL_EDGE = 90;
const AUTO_SCROLL_MAX_SPEED = 18;

export function AlbumPreview({
  items,
  visibleFields,
  formatDate,
  formatTime,
  language,
  selectedIds,
  onCaptionChange,
  onToggleSelect,
  onMove,
  onMoveStep,
}: AlbumPreviewProps) {
  const [lightboxItemId, setLightboxItemId] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const gridRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const dragRef = useRef<DragState | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  // Only photos open in the lightbox; videos already have native fullscreen controls.
  const photoItems = items.filter((item) => item.media.type === "image");
  const lightboxIndex = photoItems.findIndex((item) => item.id === lightboxItemId);
  const lightboxItem = lightboxIndex === -1 ? null : photoItems[lightboxIndex];
  const draggedItem = drag ? items.find((item) => item.id === drag.id) : undefined;

  const dragId = drag?.id;

  useEffect(() => {
    if (!dragId) return;

    function updateDropTarget() {
      const grid = gridRef.current;
      const current = dragRef.current;
      if (!grid || !current) return;
      const { x, y } = pointerRef.current;
      const card = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-item-id]");
      if (!card || !grid.contains(card)) return;

      const targetId = card.dataset.itemId!;
      const rect = card.getBoundingClientRect();
      const gridStyle = getComputedStyle(grid);
      const columns = gridStyle.gridTemplateColumns.split(" ").filter(Boolean).length;
      let after: boolean;
      if (columns > 1) {
        const pastMiddle = x > rect.left + rect.width / 2;
        after = gridStyle.direction === "rtl" ? !pastMiddle : pastMiddle;
      } else {
        after = y > rect.top + rect.height / 2;
      }

      const next: DragState =
        targetId === current.id
          ? { ...current, overId: null }
          : { ...current, overId: targetId, position: after ? "after" : "before" };
      if (next.overId !== current.overId || next.position !== current.position) {
        dragRef.current = next;
        setDrag(next);
      }
    }

    function positionGhost() {
      const ghost = ghostRef.current;
      if (!ghost) return;
      const { x, y } = pointerRef.current;
      ghost.style.transform = `translate(${x - 44}px, ${y - 44}px)`;
    }

    // Scroll the page while the pointer rests near the top/bottom edge, so a
    // photo can be carried past the visible part of the album on a phone.
    let frame = 0;
    function autoScroll() {
      const { y } = pointerRef.current;
      const height = window.innerHeight;
      let speed = 0;
      if (y < AUTO_SCROLL_EDGE) speed = -AUTO_SCROLL_MAX_SPEED * (1 - y / AUTO_SCROLL_EDGE);
      else if (y > height - AUTO_SCROLL_EDGE)
        speed = AUTO_SCROLL_MAX_SPEED * (1 - (height - y) / AUTO_SCROLL_EDGE);
      if (speed !== 0) {
        window.scrollBy(0, speed);
        updateDropTarget();
      }
      frame = requestAnimationFrame(autoScroll);
    }
    frame = requestAnimationFrame(autoScroll);
    positionGhost();

    function handleMove(event: PointerEvent) {
      pointerRef.current = { x: event.clientX, y: event.clientY };
      positionGhost();
      updateDropTarget();
    }

    function finish(commit: boolean) {
      const current = dragRef.current;
      if (commit && current?.overId) {
        onMoveRef.current(current.id, current.overId, current.position);
      }
      dragRef.current = null;
      setDrag(null);
    }

    const handleUp = () => finish(true);
    const handleCancel = () => finish(false);
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish(false);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleCancel);
    window.addEventListener("keydown", handleKey);
    document.body.classList.add("is-dragging");
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleCancel);
      window.removeEventListener("keydown", handleKey);
      document.body.classList.remove("is-dragging");
    };
  }, [dragId]);

  function handleDragHandlePointerDown(id: string, event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    pointerRef.current = { x: event.clientX, y: event.clientY };
    const state: DragState = { id, overId: null, position: "before" };
    dragRef.current = state;
    setDrag(state);
  }

  if (items.length === 0) {
    return <p className="empty-state">{t(language, "emptyState")}</p>;
  }

  return (
    <>
      <div className="album-grid" ref={gridRef}>
        {items.map((item, index) => {
          const previous = items[index - 1];
          const showDatePill =
            visibleFields.date && item.dateRaw !== "" && (!previous || previous.dateRaw !== item.dateRaw);
          return (
            <Fragment key={item.id}>
              {showDatePill && (
                <div className="date-pill-row">
                  <span className="date-pill">{formatDate(item.dateRaw)}</span>
                </div>
              )}
              <AlbumCard
                item={item}
                language={language}
                selected={selectedIds.has(item.id)}
                visibleFields={visibleFields}
                formatTime={formatTime}
                canMoveEarlier={index > 0}
                canMoveLater={index < items.length - 1}
                isDragging={drag?.id === item.id}
                dropPosition={drag?.overId === item.id ? drag.position : null}
                onCaptionChange={onCaptionChange}
                onToggleSelect={onToggleSelect}
                onOpenLightbox={setLightboxItemId}
                onMoveStep={onMoveStep}
                onDragHandlePointerDown={handleDragHandlePointerDown}
              />
            </Fragment>
          );
        })}
      </div>

      {draggedItem && (
        <div className="drag-ghost" ref={ghostRef} aria-hidden="true">
          {draggedItem.media.type === "image" ? (
            <img src={draggedItem.media.url} alt="" />
          ) : (
            <video src={draggedItem.media.url} muted />
          )}
        </div>
      )}

      {lightboxItem && (
        <Lightbox
          item={lightboxItem}
          formatDate={formatDate}
          formatTime={formatTime}
          language={language}
          hasPrev={lightboxIndex > 0}
          hasNext={lightboxIndex < photoItems.length - 1}
          onClose={() => setLightboxItemId(null)}
          onPrev={() => setLightboxItemId(photoItems[lightboxIndex - 1].id)}
          onNext={() => setLightboxItemId(photoItems[lightboxIndex + 1].id)}
        />
      )}
    </>
  );
}
