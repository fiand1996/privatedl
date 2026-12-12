import React from "react";
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileDown,
  FolderOpen,
  Loader2,
  RotateCcw,
  Terminal,
  XCircle,
} from "lucide-react";
import { DownloadStatus, type DownloadJobRecord } from "@repo/contracts";
import { Badge } from "../../../common/components/ui/Badge";
import { Button } from "../../../common/components/ui/Button";
import { Card } from "../../../common/components/ui/Card";
import { EmptyState } from "../../../common/components/ui/EmptyState";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import {
  formatDownloadedFiles,
  resolveLocateFolderPath,
} from "./dashboard-utils";

interface RecentDownloadsListProps {
  loading: boolean;
  jobs: DownloadJobRecord[];
  onViewAll: () => void;
  onAddLinks: () => void;
  onOpenLogs: (jobId: string) => void;
  onLocateInFiles: (folderPath: string) => void;
  onCancel: (jobId: string) => void;
  onRetry: (jobId: string) => void;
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

export const RecentDownloadsList: React.FC<RecentDownloadsListProps> = ({
  loading,
  jobs,
  onViewAll,
  onAddLinks,
  onOpenLogs,
  onLocateInFiles,
  onCancel,
  onRetry,
}) => {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-content-muted">
          Recent Downloads
        </h2>
        <Button variant="ghost" size="sm" onClick={onViewAll}>
          <span>View all</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </div>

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
          onAction={onAddLinks}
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
                  <p className="text-xs text-content-muted truncate">
                    {job.url}
                  </p>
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
                    onClick={() => onLocateInFiles(resolveLocateFolderPath(job))}
                    title="Locate in File Manager"
                  >
                    <FolderOpen className="h-4 w-4 text-accent" />
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onOpenLogs(job.id)}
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
                    onClick={() => onCancel(job.id)}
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
                    onClick={() => onRetry(job.id)}
                    title="Retry or resume download"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Retry</span>
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
