import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileDown,
  FolderOpen,
  Loader2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Terminal,
  Trash2,
  XCircle,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  DownloadEngine,
  DownloadStatus,
  SseEventType,
  type DownloadJobRecord,
  type SiteProfileRecord,
} from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { useSSE } from "../../common/hooks/useSSE";
import { useToast } from "../../common/context/ToastContext";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { Pagination } from "../../common/components/ui/Pagination";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { Textarea } from "../../common/components/ui/Textarea";
import { resolveLocateFolderPath } from "../dashboard/components/dashboard-utils";
import {
  matchSiteProfilesForUrls,
  summarizeSiteProfileTags,
} from "../site-profiles/site-profile-utils";
import { DownloadLogsModal } from "./DownloadLogsModal";

function formatDownloadedFiles(job: DownloadJobRecord): string | null {
  if (job.totalItems !== null && job.totalItems > 0) {
    return `${job.downloadedItems} / ${job.totalItems} ${job.totalItems === 1 ? "file" : "files"}`;
  }
  if (job.downloadedItems > 0) {
    return `${job.downloadedItems} ${job.downloadedItems === 1 ? "file" : "files"}`;
  }
  return null;
}

function renderStatusBadge(status: DownloadStatus) {
  switch (status) {
    case DownloadStatus.COMPLETED:
      return (
        <Badge variant="success">
          <CheckCircle2 className="h-3 w-3 mr-1" />
          Completed
        </Badge>
      );
    case DownloadStatus.RUNNING:
      return (
        <Badge variant="info">
          <Loader2 className="h-3 w-3 mr-1 animate-spin" />
          Running
        </Badge>
      );
    case DownloadStatus.FAILED:
      return (
        <Badge variant="danger">
          <XCircle className="h-3 w-3 mr-1" />
          Failed
        </Badge>
      );
    case DownloadStatus.CANCELLED:
      return (
        <Badge variant="warning">
          <Ban className="h-3 w-3 mr-1" />
          Cancelled
        </Badge>
      );
    case DownloadStatus.QUEUED:
    default:
      return (
        <Badge variant="default">
          <Clock className="h-3 w-3 mr-1" />
          Queued
        </Badge>
      );
  }
}

export const DownloadsView: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [urlsText, setUrlsText] = useState("");
  const [engine, setEngine] = useState<DownloadEngine>(DownloadEngine.AUTO);
  const [targetSubPath, setTargetSubPath] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [siteProfiles, setSiteProfiles] = useState<SiteProfileRecord[]>([]);

  const matchedProfiles = useMemo(
    () => matchSiteProfilesForUrls(siteProfiles, urlsText),
    [siteProfiles, urlsText],
  );

  const [jobs, setJobs] = useState<DownloadJobRecord[]>([]);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [logModalJobId, setLogModalJobId] = useState<string | null>(null);
  const activeLogJob = useMemo(
    () => jobs.find((j) => j.id === logModalJobId) ?? null,
    [jobs, logModalJobId],
  );

  const loadJobs = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.downloads.list({ page, limit });
      setJobs(res.jobs);
      setTotalItems(res.pagination.total);
      setTotalPages(res.pagination.totalPages);
      if (page > res.pagination.totalPages && res.pagination.totalPages >= 1) {
        setPage(res.pagination.totalPages);
      }
    } catch {
      if (!silent) toast.error("Failed to load download queue");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [page, limit, toast]);

  useEffect(() => {
    void loadJobs(false);
  }, [loadJobs]);

  useEffect(() => {
    void api.siteProfiles
      .list()
      .then(setSiteProfiles)
      .catch(() => {});
  }, []);

  const sseHandlers = useMemo(
    () => ({
      [SseEventType.DOWNLOAD_QUEUED]: () => void loadJobs(true),
      [SseEventType.DOWNLOAD_PROGRESS]: () => void loadJobs(true),
      [SseEventType.DOWNLOAD_COMPLETED]: () => void loadJobs(true),
      [SseEventType.DOWNLOAD_FAILED]: () => void loadJobs(true),
      [SseEventType.DOWNLOAD_CANCELLED]: () => void loadJobs(true),
    }),
    [loadJobs],
  );

  useSSE({ onEvent: sseHandlers });

  const handleEnqueue = async (e: React.FormEvent) => {
    e.preventDefault();
    const urls = urlsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (urls.length === 0) {
      toast.error("Paste at least one URL");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.downloads.enqueue({
        urls,
        engine,
        targetSubPath: targetSubPath.trim(),
      });
      setUrlsText("");
      setAddModalOpen(false);
      toast.success(`Queued ${res.queuedCount} download job${res.queuedCount > 1 ? "s" : ""}`);
      if (page !== 1) {
        setPage(1);
      } else {
        void loadJobs(true);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to queue downloads");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id: string) => {
    try {
      await api.downloads.cancel(id);
      toast.success("Download cancelled");
      void loadJobs(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel job");
    }
  };

  const handleRetry = async (id: string) => {
    try {
      await api.downloads.retry(id);
      toast.success("Download re-queued to resume");
      void loadJobs(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to retry job");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.downloads.delete(id);
      setJobs((prev) => prev.filter((j) => j.id !== id));
      setTotalItems((prev) => Math.max(0, prev - 1));
      void loadJobs(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to delete record");
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-content-primary">
            Downloads
          </h1>
          <p className="text-sm text-content-muted mt-0.5">
            Queue URLs for native yt-dlp &amp; gallery-dl background downloads into your personal directory.
          </p>
        </div>

        <Button size="sm" onClick={() => setAddModalOpen(true)}>
          <Plus className="h-4 w-4" />
          <span>Add Links</span>
        </Button>
      </div>

      {/* Queue List */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-content-muted">
          Recent Jobs ({totalItems})
        </h2>

        {loading && jobs.length === 0 ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full rounded-2xl" />
            <Skeleton className="h-20 w-full rounded-2xl" />
          </div>
        ) : jobs.length === 0 ? (
          <EmptyState
            icon={<Download className="h-6 w-6" />}
            title="No downloads yet"
            description="Add one or more URLs to queue background downloads with yt-dlp or gallery-dl."
            actionLabel="Add Links"
            onAction={() => setAddModalOpen(true)}
          />
        ) : (
          <div className="space-y-2.5">
            {jobs.map((job) => (
              <Card
                key={job.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {renderStatusBadge(job.status)}
                    <Badge variant="default">{job.engine}</Badge>
                    {formatDownloadedFiles(job) && (
                      <Badge variant="info">
                        <FileDown className="h-3 w-3 mr-1" />
                        {formatDownloadedFiles(job)}
                      </Badge>
                    )}
                    {job.status === DownloadStatus.RUNNING &&
                      job.progressPercent !== null && (
                        <span className="text-xs font-mono text-content-muted">
                          {Math.round(job.progressPercent)}%
                        </span>
                      )}
                    {job.targetSubPath && (
                      <span className="text-xs font-mono text-content-muted">
                        /{job.targetSubPath}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-medium text-content-primary truncate">
                    {job.title || job.url}
                  </p>
                  {job.title && (
                    <p className="text-xs text-content-muted truncate">{job.url}</p>
                  )}
                  {job.status === DownloadStatus.RUNNING &&
                    job.progressPercent !== null && (
                      <div className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-elevated">
                        <div
                          className="h-full rounded-full bg-accent transition-all duration-300"
                          style={{
                            width: `${Math.max(0, Math.min(100, job.progressPercent))}%`,
                          }}
                        />
                      </div>
                    )}
                  {job.errorMessage && (
                    <p className="text-xs text-danger line-clamp-2">
                      {job.errorMessage}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {job.status === DownloadStatus.COMPLETED && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const folderPath = resolveLocateFolderPath(job);
                        navigate(
                          folderPath
                            ? `/files?path=${encodeURIComponent(folderPath)}`
                            : "/files",
                        );
                      }}
                      title="Locate in File Manager"
                    >
                      <FolderOpen className="h-4 w-4 text-accent" />
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setLogModalJobId(job.id)}
                    title="View live CLI logs"
                  >
                    <Terminal className="h-4 w-4 text-content-muted" />
                  </Button>
                  <a
                    href={job.url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2 rounded-xl text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors"
                    title="Open source URL"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                  {(job.status === DownloadStatus.QUEUED ||
                    job.status === DownloadStatus.RUNNING) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleCancel(job.id)}
                    >
                      <Ban className="h-3.5 w-3.5" />
                      <span>Cancel</span>
                    </Button>
                  )}
                  {(job.status === DownloadStatus.FAILED ||
                    job.status === DownloadStatus.CANCELLED) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleRetry(job.id)}
                      title="Retry or resume download"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Retry</span>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void handleDelete(job.id)}
                    title="Remove record"
                  >
                    <Trash2 className="h-4 w-4 text-danger" />
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}

        {totalItems > 0 && (
          <Pagination
            page={page}
            totalPages={totalPages}
            totalItems={totalItems}
            limit={limit}
            onPageChange={setPage}
            onLimitChange={setLimit}
            itemName="jobs"
          />
        )}
      </div>

      <Modal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Download Links"
        description="Queue URLs for native yt-dlp & gallery-dl background downloads into your personal directory."
        maxWidth="xl"
      >
        <form onSubmit={handleEnqueue} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
              URLs (one per line)
            </label>
            <Textarea
              rows={4}
              value={urlsText}
              onChange={(e) => setUrlsText(e.target.value)}
              placeholder={"https://www.youtube.com/watch?v=...\nhttps://example.com/gallery/..."}
              autoFocus
            />
          </div>

          {matchedProfiles.length > 0 && (
            <div className="rounded-xl border border-border-default bg-surface p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-content-primary">
                <SlidersHorizontal className="h-3.5 w-3.5 text-accent" />
                <span>
                  Matched Site{" "}
                  {matchedProfiles.length === 1 ? "Profile" : "Profiles"}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {matchedProfiles.map((p) => {
                  const tags = summarizeSiteProfileTags(p);
                  return (
                    <Badge key={p.id} variant="info">
                      {p.name}
                      {tags.length > 0 ? ` · ${tags.join(" · ")}` : ""}
                    </Badge>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                Engine
              </label>
              <select
                value={engine}
                onChange={(e) => setEngine(e.target.value as DownloadEngine)}
                className="w-full bg-surface border border-border-default rounded-[14px] px-3.5 py-2.5 text-sm text-content-primary transition-colors duration-150 focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/50"
              >
                <option value={DownloadEngine.AUTO}>
                  Auto (Site Profile / Detect)
                </option>
                <option value={DownloadEngine.YTDLP}>yt-dlp (Video / Audio)</option>
                <option value={DownloadEngine.GALLERYDL}>gallery-dl (Images / Manga)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-content-muted mb-1.5">
                Target Subfolder (Optional)
              </label>
              <Input
                value={targetSubPath}
                onChange={(e) => setTargetSubPath(e.target.value)}
                placeholder="Blank uses Site Profile default or root"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setAddModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              <Plus className="h-4 w-4" />
              <span>{submitting ? "Queueing..." : "Queue Downloads"}</span>
            </Button>
          </div>
        </form>
      </Modal>

      <DownloadLogsModal
        job={activeLogJob}
        onClose={() => setLogModalJobId(null)}
      />
    </div>
  );
};
