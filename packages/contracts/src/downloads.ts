import type { DownloadEngine, DownloadStatus } from "./enums.js";

// ==========================================
// Download Job DTOs (Scaffold for yt-dlp / gallery-dl)
// ==========================================

export interface DownloadJobRecord {
  id: string;
  userId: string;
  url: string;
  engine: DownloadEngine;
  status: DownloadStatus;
  title: string | null;
  targetSubPath: string;
  outputPath: string | null;
  progressPercent: number | null;
  downloadedItems: number;
  totalItems: number | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface EnqueueDownloadsInput {
  urls: string[];
  engine?: DownloadEngine;
  targetSubPath?: string;
}

export interface EnqueueDownloadsResult {
  jobs: DownloadJobRecord[];
  queuedCount: number;
}

export interface QueryDownloadsInput {
  page?: number;
  limit?: number;
  status?: DownloadStatus;
  engine?: DownloadEngine;
}

export interface DownloadStats {
  queued: number;
  running: number;
  completed: number;
  failed: number;
  cancelled: number;
  total: number;
}

export interface DownloadActivityDay {
  date: string;
  completed: number;
  failed: number;
  other: number;
  total: number;
}

export interface DownloadActivityResponse {
  days: number;
  series: DownloadActivityDay[];
}
