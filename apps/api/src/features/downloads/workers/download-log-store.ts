// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_REGEX = /\u001B\[[0-9;]*[a-zA-Z]/g;
const URL_CREDENTIALS_REGEX =
  /((?:https?|socks4a?|socks5h?):\/\/[^:\s/@]+):([^@\s/]+)@/gi;

const MAX_LINES_PER_JOB = 500;
const MAX_LINE_LENGTH = 1000;
const MAX_TRACKED_JOBS = 100;
const COMPLETED_JOB_TTL_MS = 15 * 60 * 1000;

export type DownloadLogStream = "stdout" | "stderr" | "system";

export interface DownloadLogEntry {
  seq: number;
  ts: string;
  stream: DownloadLogStream;
  text: string;
}

type LogListener = (entry: DownloadLogEntry) => void;
type CompleteListener = (status: string) => void;

interface JobLogBucket {
  entries: DownloadLogEntry[];
  nextSeq: number;
  listeners: Set<LogListener>;
  completeListeners: Set<CompleteListener>;
  updatedAt: number;
  completedAt: number | null;
}

export function sanitizeCliLogLine(raw: string): string {
  const cleaned = raw
    .replace(ANSI_ESCAPE_REGEX, "")
    .replace(/\r/g, "")
    .replace(URL_CREDENTIALS_REGEX, "$1:***@")
    .trimEnd();

  if (cleaned.length <= MAX_LINE_LENGTH) return cleaned;
  return `${cleaned.slice(0, MAX_LINE_LENGTH - 3)}...`;
}

class DownloadLogStore {
  private readonly buckets = new Map<string, JobLogBucket>();

  private getOrCreateBucket(jobId: string): JobLogBucket {
    let bucket = this.buckets.get(jobId);
    if (!bucket) {
      this.pruneIfNeeded();
      bucket = {
        entries: [],
        nextSeq: 1,
        listeners: new Set(),
        completeListeners: new Set(),
        updatedAt: Date.now(),
        completedAt: null,
      };
      this.buckets.set(jobId, bucket);
    }
    return bucket;
  }

  private pruneIfNeeded(): void {
    const now = Date.now();
    for (const [id, bucket] of this.buckets.entries()) {
      if (
        bucket.listeners.size === 0 &&
        bucket.completedAt !== null &&
        now - bucket.completedAt > COMPLETED_JOB_TTL_MS
      ) {
        this.buckets.delete(id);
      }
    }

    if (this.buckets.size < MAX_TRACKED_JOBS) return;

    // Evict oldest inactive buckets first
    const candidates = Array.from(this.buckets.entries())
      .filter(([, b]) => b.listeners.size === 0)
      .sort((a, b) => a[1].updatedAt - b[1].updatedAt);

    for (const [id] of candidates) {
      if (this.buckets.size < MAX_TRACKED_JOBS) break;
      this.buckets.delete(id);
    }
  }

  append(jobId: string, stream: DownloadLogStream, rawLine: string): DownloadLogEntry | null {
    const text = sanitizeCliLogLine(rawLine);
    if (!text) return null;

    const bucket = this.getOrCreateBucket(jobId);
    bucket.completedAt = null;
    bucket.updatedAt = Date.now();

    const entry: DownloadLogEntry = {
      seq: bucket.nextSeq++,
      ts: new Date().toISOString(),
      stream,
      text,
    };

    bucket.entries.push(entry);
    if (bucket.entries.length > MAX_LINES_PER_JOB) {
      bucket.entries.shift();
    }

    for (const listener of bucket.listeners) {
      try {
        listener(entry);
      } catch {
        // isolate subscriber errors
      }
    }

    return entry;
  }

  getSnapshot(jobId: string): DownloadLogEntry[] {
    const bucket = this.buckets.get(jobId);
    return bucket ? [...bucket.entries] : [];
  }

  markCompleted(jobId: string, finalStatus = "completed"): void {
    const bucket = this.buckets.get(jobId);
    if (!bucket) return;
    bucket.completedAt = Date.now();
    bucket.updatedAt = bucket.completedAt;
    const listeners = Array.from(bucket.completeListeners);
    bucket.completeListeners.clear();
    for (const onComplete of listeners) {
      try {
        onComplete(finalStatus);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  clear(jobId: string): void {
    const bucket = this.buckets.get(jobId);
    if (!bucket) return;
    bucket.entries = [];
    if (bucket.listeners.size === 0 && bucket.completeListeners.size === 0) {
      this.buckets.delete(jobId);
    }
  }

  subscribe(
    jobId: string,
    listener: LogListener,
    onComplete?: CompleteListener,
  ): () => void {
    const bucket = this.getOrCreateBucket(jobId);
    bucket.listeners.add(listener);
    if (onComplete) {
      bucket.completeListeners.add(onComplete);
    }
    return () => {
      bucket.listeners.delete(listener);
      if (onComplete) {
        bucket.completeListeners.delete(onComplete);
      }
      if (
        bucket.listeners.size === 0 &&
        bucket.completeListeners.size === 0 &&
        bucket.completedAt !== null &&
        Date.now() - bucket.completedAt > COMPLETED_JOB_TTL_MS
      ) {
        this.buckets.delete(jobId);
      }
    };
  }
}

export const downloadLogStore = new DownloadLogStore();
