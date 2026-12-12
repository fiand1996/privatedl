import type { DownloadJobRecord } from "@repo/contracts";

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatDownloadedFiles(job: DownloadJobRecord): string | null {
  if (job.totalItems !== null && job.totalItems > 0) {
    return `${job.downloadedItems} / ${job.totalItems} ${job.totalItems === 1 ? "file" : "files"}`;
  }
  if (job.downloadedItems > 0) {
    return `${job.downloadedItems} ${job.downloadedItems === 1 ? "file" : "files"}`;
  }
  return null;
}

export function resolveLocateFolderPath(job: DownloadJobRecord): string {
  if (job.outputPath) {
    const normalized = job.outputPath.replace(/^\/+|\/+$/g, "");
    const lastSlash = normalized.lastIndexOf("/");
    if (lastSlash > 0) {
      return normalized.slice(0, lastSlash);
    }
    return "";
  }
  return job.targetSubPath.replace(/^\/+|\/+$/g, "");
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const monthNames = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  return `${monthNames[monthIdx] ?? parts[1]} ${day}`;
}
