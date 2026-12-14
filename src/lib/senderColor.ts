// Group chats give each participant their own name color. These hues stay
// readable on both the light and the dark bubble backgrounds.
const SENDER_COLORS = [
  "#1f9d74",
  "#d0626c",
  "#3d7fd6",
  "#c97a1e",
  "#8f63d2",
  "#159bb0",
  "#c25a9f",
  "#6f8f1f",
  "#d1543b",
  "#5a6fd6",
];

export function senderColor(sender: string | undefined): string {
  if (!sender) return "var(--wa-text-muted)";
  let hash = 0;
  for (const char of sender) {
    hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  }
  return SENDER_COLORS[hash % SENDER_COLORS.length];
}

export function senderInitial(sender: string): string {
  return Array.from(sender.trim())[0]?.toUpperCase() ?? "?";
}
