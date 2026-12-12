import React, { useCallback, useEffect, useMemo, useState } from "react";
import { LayoutDashboard, Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  ProxyRotationStrategy,
  SseEventType,
  type DownloadActivityDay,
  type DownloadJobRecord,
  type DownloadStats,
  type FileStorageStats,
  type ProxyRecord,
  type ProxyRoutingConfig,
  type SiteProfileRecord,
} from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { useAuth } from "../../context/AuthContext";
import { useSSE } from "../../common/hooks/useSSE";
import { useToast } from "../../common/context/ToastContext";
import { Button } from "../../common/components/ui/Button";
import { DownloadLogsModal } from "../downloads/DownloadLogsModal";
import { DashboardSummaryCards } from "./components/DashboardSummaryCards";
import { DownloadActivityChart } from "./components/DownloadActivityChart";
import { QuickAddLinksModal } from "./components/QuickAddLinksModal";
import { RecentDownloadsList } from "./components/RecentDownloadsList";
import { StorageBreakdownChart } from "./components/StorageBreakdownChart";

const ACTIVITY_DAYS = 14;

export const DashboardView: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();

  const [loading, setLoading] = useState(true);
  const [downloadStats, setDownloadStats] = useState<DownloadStats>({
    queued: 0,
    running: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
    total: 0,
  });
  const [activitySeries, setActivitySeries] = useState<DownloadActivityDay[]>(
    [],
  );
  const [storageStats, setStorageStats] = useState<FileStorageStats>({
    totalBytes: 0,
    fileCount: 0,
    folderCount: 0,
    byCategory: [],
  });
  const [recentJobs, setRecentJobs] = useState<DownloadJobRecord[]>([]);
  const [siteProfiles, setSiteProfiles] = useState<SiteProfileRecord[]>([]);
  const [proxies, setProxies] = useState<ProxyRecord[]>([]);
  const [proxyConfig, setProxyConfig] = useState<ProxyRoutingConfig>({
    enabled: false,
    rotationStrategy: ProxyRotationStrategy.ROUND_ROBIN,
    cooldownMinutes: 5,
  });

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [logModalJobId, setLogModalJobId] = useState<string | null>(null);
  const activeLogJob = useMemo(
    () => recentJobs.find((j) => j.id === logModalJobId) ?? null,
    [recentJobs, logModalJobId],
  );

  const loadDashboard = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [
          dlStats,
          activityRes,
          fileStats,
          jobsRes,
          siteProfilesRes,
          proxiesRes,
        ] = await Promise.all([
          api.dashboard.downloads(),
          api.dashboard.activity(ACTIVITY_DAYS),
          api.dashboard.storage(),
          api.downloads.list({ page: 1, limit: 5 }),
          api.siteProfiles.list(),
          api.proxies.list(),
        ]);

        setDownloadStats(dlStats);
        setActivitySeries(activityRes.series);
        setStorageStats(fileStats);
        setRecentJobs(jobsRes.jobs);
        setSiteProfiles(siteProfilesRes);
        setProxies(proxiesRes.proxies);
        setProxyConfig(proxiesRes.config);
      } catch {
        if (!silent) toast.error("Failed to load dashboard overview");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  const sseHandlers = useMemo(
    () => ({
      [SseEventType.DOWNLOAD_QUEUED]: () => void loadDashboard(true),
      [SseEventType.DOWNLOAD_PROGRESS]: () => void loadDashboard(true),
      [SseEventType.DOWNLOAD_COMPLETED]: () => void loadDashboard(true),
      [SseEventType.DOWNLOAD_FAILED]: () => void loadDashboard(true),
      [SseEventType.DOWNLOAD_CANCELLED]: () => void loadDashboard(true),
      [SseEventType.FILES_CHANGED]: () => void loadDashboard(true),
    }),
    [loadDashboard],
  );

  useSSE({ onEvent: sseHandlers });

  const handleCancel = async (id: string) => {
    try {
      await api.downloads.cancel(id);
      toast.success("Download cancelled");
      void loadDashboard(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to cancel job");
    }
  };

  const handleRetry = async (id: string) => {
    try {
      await api.downloads.retry(id);
      toast.success("Download re-queued to resume");
      void loadDashboard(true);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to retry job");
    }
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-content-primary flex items-center gap-2.5">
            <LayoutDashboard className="h-6 w-6 text-accent" />
            <span>Dashboard</span>
          </h1>
          <p className="text-sm text-content-muted mt-0.5">
            Welcome back{user?.username ? `, ${user.username}` : ""}. Here is an overview of your downloads, storage, and routing.
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => setAddModalOpen(true)}
          className="shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Add Links</span>
        </Button>
      </div>

      <DashboardSummaryCards
        loading={loading}
        downloadStats={downloadStats}
        storageStats={storageStats}
        siteProfiles={siteProfiles}
        proxies={proxies}
        proxyConfig={proxyConfig}
        onNavigate={(path) => navigate(path)}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <DownloadActivityChart
          loading={loading}
          days={ACTIVITY_DAYS}
          series={activitySeries}
        />
        <StorageBreakdownChart
          loading={loading}
          storageStats={storageStats}
        />
      </div>

      <RecentDownloadsList
        loading={loading}
        jobs={recentJobs}
        onViewAll={() => navigate("/downloads")}
        onAddLinks={() => setAddModalOpen(true)}
        onOpenLogs={setLogModalJobId}
        onLocateInFiles={(folderPath) =>
          navigate(
            folderPath ? `/files?path=${encodeURIComponent(folderPath)}` : "/files",
          )
        }
        onCancel={(id) => void handleCancel(id)}
        onRetry={(id) => void handleRetry(id)}
      />

      <QuickAddLinksModal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onQueued={() => void loadDashboard(true)}
        siteProfiles={siteProfiles}
      />

      <DownloadLogsModal
        job={activeLogJob}
        onClose={() => setLogModalJobId(null)}
      />
    </div>
  );
};
