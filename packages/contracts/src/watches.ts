import type { DownloadEngine } from "./enums.js";
import type { DownloadJobRecord } from "./downloads.js";

// ==========================================
// Scheduled Download Watchlist DTOs
// ==========================================

export interface DownloadWatchRecord {
  id: string;
  userId: string;
  name: string;
  url: string;
  engine: DownloadEngine;
  targetSubPath: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastJobId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDownloadWatchInput {
  name: string;
  url: string;
  engine?: DownloadEngine;
  targetSubPath?: string;
  intervalMinutes?: number;
  enabled?: boolean;
}

export interface UpdateDownloadWatchInput {
  name?: string;
  url?: string;
  engine?: DownloadEngine;
  targetSubPath?: string;
  intervalMinutes?: number;
  enabled?: boolean;
}

export interface RunDownloadWatchResult {
  watch: DownloadWatchRecord;
  job: DownloadJobRecord;
}
