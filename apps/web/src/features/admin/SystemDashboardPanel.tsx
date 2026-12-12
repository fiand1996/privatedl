import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Layers,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  SystemQueueAction,
  SystemQueueId,
  type HealthCheckResult,
  type QueueMonitorStatus,
  type SystemJobsOverview,
} from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { useToast } from "../../common/context/ToastContext";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { AdminTabHeader } from "./AdminTabHeader";

const QUEUE_DISPLAY_META: Record<
  SystemQueueId,
  { title: string; description: string }
> = {
  [SystemQueueId.DOWNLOAD]: {
    title: "Download Processing",
    description: "BullMQ worker queue for native yt-dlp & gallery-dl jobs",
  },
};

export const SystemDashboardPanel: React.FC = () => {
  const [health, setHealth] = useState<HealthCheckResult | null>(null);
  const [jobs, setJobs] = useState<SystemJobsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionKey, setActionKey] = useState<string | null>(null);
  const toast = useToast();

  const refreshAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [h, j] = await Promise.all([
        api.health.check(),
        api.health.getJobs(),
      ]);
      setHealth(h);
      setJobs(j);
    } catch {
      // ignore transient error
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll(false);
    const timer = window.setInterval(() => {
      void refreshAll(true);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [refreshAll]);

  const handleQueueAction = async (
    queueId: SystemQueueId,
    action: SystemQueueAction,
  ) => {
    const key = `${queueId}:${action}`;
    setActionKey(key);
    try {
      const res = await api.health.runQueueAction(queueId, action);
      setJobs((prev) =>
        prev
          ? {
              ...prev,
              queues: prev.queues.map((q) =>
                q.id === queueId ? res.queue : q,
              ),
            }
          : prev,
      );
      toast.success(`Queue action "${action}" completed`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Queue action failed");
    } finally {
      setActionKey(null);
    }
  };

  if (loading && !health) {
    return (
      <div className="max-w-6xl mx-auto p-6 sm:p-8 space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
          <Skeleton className="h-32 rounded-2xl" />
        </div>
      </div>
    );
  }

  const tools = jobs?.tools ?? health?.tools;

  return (
    <div className="max-w-6xl mx-auto p-6 sm:p-8 space-y-6">
      <AdminTabHeader
        title={
          <>
            <Activity className="h-5 w-5 text-accent" />
            <span>System Dashboard</span>
          </>
        }
        description="Monitor SQLite, Redis, CLI downloader binaries, and BullMQ queue health."
        actions={
          <Button variant="secondary" onClick={() => void refreshAll(false)}>
            <RefreshCw className="h-4 w-4" />
            <span>Refresh</span>
          </Button>
        }
      />

      {/* Core Services */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-content-muted">
            <span className="flex items-center gap-1.5 font-medium">
              <Database className="h-4 w-4 text-accent" />
              SQLite Database
            </span>
            <Badge
              variant={
                health?.services.database.status === "up" ? "success" : "danger"
              }
            >
              {health?.services.database.status ?? "unknown"}
            </Badge>
          </div>
          <div className="text-lg font-bold text-content-primary tabular-nums">
            {health?.services.database.responseTimeMs ?? 0} ms
          </div>
        </Card>

        <Card className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-content-muted">
            <span className="flex items-center gap-1.5 font-medium">
              <Layers className="h-4 w-4 text-accent" />
              Redis Queue
            </span>
            <Badge
              variant={
                health?.services.redis.status === "up" ? "success" : "danger"
              }
            >
              {health?.services.redis.status ?? "unknown"}
            </Badge>
          </div>
          <div className="text-lg font-bold text-content-primary tabular-nums">
            {health?.services.redis.status === "up"
              ? `${health.services.redis.responseTimeMs ?? 0} ms`
              : "Offline"}
          </div>
        </Card>

        <Card className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-content-muted">
            <span className="flex items-center gap-1.5 font-medium">
              <Clock className="h-4 w-4 text-accent" />
              Uptime
            </span>
            <Badge variant="default">v{health?.version ?? "0.1.0"}</Badge>
          </div>
          <div className="text-lg font-bold text-content-primary tabular-nums">
            {health?.uptime.formatted ?? "—"}
          </div>
        </Card>

        <Card className="p-5 space-y-2">
          <div className="flex items-center justify-between text-xs text-content-muted">
            <span className="flex items-center gap-1.5 font-medium">
              <Cpu className="h-4 w-4 text-accent" />
              Memory (RSS)
            </span>
          </div>
          <div className="text-lg font-bold text-content-primary tabular-nums">
            {health?.memory.rss ?? "—"}
          </div>
        </Card>
      </div>

      {/* Native CLI Downloader Binaries */}
      {tools && (
        <Card className="p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Terminal className="h-4.5 w-4.5 text-accent" />
            <h2 className="text-sm font-semibold text-content-primary">
              Native Downloader Binaries
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              { label: "yt-dlp", info: tools.ytdlp },
              { label: "gallery-dl", info: tools.gallerydl },
              { label: "ffmpeg", info: tools.ffmpeg },
            ].map(({ label, info }) => (
              <div
                key={label}
                className="rounded-xl border border-border-default bg-surface p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold text-content-primary">
                    {label}
                  </span>
                  {info.available ? (
                    <Badge variant="success">
                      <CheckCircle2 className="h-3 w-3 mr-1" />
                      Available
                    </Badge>
                  ) : (
                    <Badge variant="warning">
                      <AlertTriangle className="h-3 w-3 mr-1" />
                      Not Found
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-content-muted truncate font-mono">
                  {info.available
                    ? info.version || info.path
                    : `Expected binary: ${info.path}`}
                </p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* BullMQ Queues */}
      <div className="space-y-4">
        {(jobs?.queues ?? []).map((queue: QueueMonitorStatus) => {
          const meta = QUEUE_DISPLAY_META[queue.id];
          return (
            <Card key={queue.id} className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-content-primary">
                      {meta?.title ?? queue.name}
                    </h3>
                    <Badge
                      variant={
                        !queue.redisAvailable
                          ? "danger"
                          : queue.paused
                            ? "warning"
                            : "success"
                      }
                    >
                      {!queue.redisAvailable
                        ? "Redis Offline"
                        : queue.paused
                          ? "Paused"
                          : "Running"}
                    </Badge>
                  </div>
                  <p className="text-xs text-content-muted mt-0.5">
                    {meta?.description ?? queue.name}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={
                      !queue.redisAvailable || actionKey !== null
                    }
                    onClick={() =>
                      void handleQueueAction(
                        queue.id,
                        queue.paused
                          ? SystemQueueAction.RESUME
                          : SystemQueueAction.PAUSE,
                      )
                    }
                  >
                    {queue.paused ? (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>Resume</span>
                      </>
                    ) : (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>Pause</span>
                      </>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={
                      !queue.redisAvailable ||
                      queue.counts.failed === 0 ||
                      actionKey !== null
                    }
                    onClick={() =>
                      void handleQueueAction(
                        queue.id,
                        SystemQueueAction.RETRY_FAILED,
                      )
                    }
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Retry Failed</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={
                      !queue.redisAvailable ||
                      queue.counts.failed === 0 ||
                      actionKey !== null
                    }
                    onClick={() =>
                      void handleQueueAction(
                        queue.id,
                        SystemQueueAction.CLEAN_FAILED,
                      )
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear Failed</span>
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: "Active", val: queue.counts.active, cls: "text-accent" },
                  {
                    label: "Waiting",
                    val: queue.counts.waiting,
                    cls: "text-content-primary",
                  },
                  {
                    label: "Delayed",
                    val: queue.counts.delayed,
                    cls: "text-warning",
                  },
                  {
                    label: "Failed",
                    val: queue.counts.failed,
                    cls: "text-danger",
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl border border-border-subtle bg-surface p-3"
                  >
                    <div className="text-[11px] uppercase tracking-wider text-content-muted">
                      {stat.label}
                    </div>
                    <div
                      className={`text-xl font-bold tabular-nums mt-1 ${stat.cls}`}
                    >
                      {stat.val}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
