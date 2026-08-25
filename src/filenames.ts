export function sanitizeTitle(title: string): string {
  return title
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120)
    .trim();
}

export function mmss(totalSeconds: number): string {
  const total = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}-${String(seconds).padStart(2, "0")}`;
}

export function exportFilename(
  title: string,
  startSec: number,
  endSec: number,
  format: string
): string {
  const safe = sanitizeTitle(title) || "clip";
  return `${safe}_${mmss(startSec)}_${mmss(endSec)}.${format}`;
}
