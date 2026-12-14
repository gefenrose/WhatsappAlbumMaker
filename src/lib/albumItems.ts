import type { AlbumFilter, AlbumItem } from "../types";

export function filterAlbumItems(
  items: AlbumItem[],
  filter: AlbumFilter,
  senderFilter: string[],
  includeVideos: boolean
): AlbumItem[] {
  return items.filter((item) => {
    if (!includeVideos && item.media.type === "video") return false;
    if (senderFilter.length > 0 && (!item.sender || !senderFilter.includes(item.sender))) return false;
    if (filter === "with-caption") return item.caption.trim() !== "";
    if (filter === "missing-caption") return item.caption.trim() === "";
    return true;
  });
}

export type DropPosition = "before" | "after";

/** Moves `id` so it sits right before/after `targetId`. Works on the full
 * list, so items hidden by the current filters keep their relative places. */
export function moveItem(
  items: AlbumItem[],
  id: string,
  targetId: string,
  position: DropPosition
): AlbumItem[] {
  if (id === targetId) return items;
  const moving = items.find((item) => item.id === id);
  if (!moving) return items;
  const rest = items.filter((item) => item.id !== id);
  const targetIndex = rest.findIndex((item) => item.id === targetId);
  if (targetIndex === -1) return items;
  rest.splice(position === "before" ? targetIndex : targetIndex + 1, 0, moving);
  return rest;
}

/** Moves an item one step among the currently visible items. */
export function moveItemStep(
  items: AlbumItem[],
  visibleItems: AlbumItem[],
  id: string,
  direction: -1 | 1
): AlbumItem[] {
  const index = visibleItems.findIndex((item) => item.id === id);
  const neighbor = visibleItems[index + direction];
  if (index === -1 || !neighbor) return items;
  return moveItem(items, id, neighbor.id, direction === -1 ? "before" : "after");
}

export function isOriginalOrder(items: AlbumItem[], originalOrder: string[]): boolean {
  const remaining = originalOrder.filter((id) => items.some((item) => item.id === id));
  return remaining.every((id, index) => items[index]?.id === id);
}

export function restoreOriginalOrder(items: AlbumItem[], originalOrder: string[]): AlbumItem[] {
  const rank = new Map(originalOrder.map((id, index) => [id, index]));
  return [...items].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
}
