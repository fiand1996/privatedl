import React from "react";
import { Download, Globe, HardDrive, SlidersHorizontal } from "lucide-react";
import {
  ProxyHealthStatus,
  type DownloadStats,
  type FileStorageStats,
  type ProxyRecord,
  type ProxyRoutingConfig,
  type SiteProfileRecord,
} from "@repo/contracts";
import { Card } from "../../../common/components/ui/Card";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import { formatBytes } from "./dashboard-utils";

interface DashboardSummaryCardsProps {
  loading: boolean;
  downloadStats: DownloadStats;
  storageStats: FileStorageStats;
  siteProfiles: SiteProfileRecord[];
  proxies: ProxyRecord[];
  proxyConfig: ProxyRoutingConfig;
  onNavigate: (path: string) => void;
}

export const DashboardSummaryCards: React.FC<DashboardSummaryCardsProps> = ({
  loading,
  downloadStats,
  storageStats,
  siteProfiles,
  proxies,
  proxyConfig,
  onNavigate,
}) => {
  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
    );
  }

  const activeDownloadCount = downloadStats.running + downloadStats.queued;
  const enabledSiteProfilesCount = siteProfiles.filter((p) => p.enabled).length;
  const enabledProxiesCount = proxies.filter((p) => p.enabled).length;
  const healthyProxiesCount = proxies.filter(
    (p) =>
      p.enabled &&
      p.status === ProxyHealthStatus.HEALTHY &&
      (!p.cooldownUntil || Date.parse(p.cooldownUntil) <= Date.now()),
  ).length;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
      <Card
        className="p-4 hover:border-border-strong transition-colors cursor-pointer"
        onClick={() => onNavigate("/downloads")}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-content-muted">
            Downloads
          </span>
          <div className="h-8 w-8 rounded-xl bg-accent-subtle text-accent flex items-center justify-center">
            <Download className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-2.5 flex items-baseline gap-2">
          <span className="text-2xl font-bold text-content-primary">
            {activeDownloadCount}
          </span>
          <span className="text-xs text-content-muted">active</span>
        </div>
        <p className="mt-1 text-xs text-content-muted">
          {downloadStats.completed} completed · {downloadStats.failed} failed
        </p>
      </Card>

      <Card
        className="p-4 hover:border-border-strong transition-colors cursor-pointer"
        onClick={() => onNavigate("/files")}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-content-muted">
            Storage
          </span>
          <div className="h-8 w-8 rounded-xl bg-info-subtle text-info flex items-center justify-center">
            <HardDrive className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-2.5 flex items-baseline gap-2">
          <span className="text-2xl font-bold text-content-primary">
            {formatBytes(storageStats.totalBytes)}
          </span>
        </div>
        <p className="mt-1 text-xs text-content-muted">
          {storageStats.fileCount}{" "}
          {storageStats.fileCount === 1 ? "file" : "files"} ·{" "}
          {storageStats.folderCount}{" "}
          {storageStats.folderCount === 1 ? "folder" : "folders"}
        </p>
      </Card>

      <Card
        className="p-4 hover:border-border-strong transition-colors cursor-pointer"
        onClick={() => onNavigate("/site-profiles")}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-content-muted">
            Site Profiles
          </span>
          <div className="h-8 w-8 rounded-xl bg-success-subtle text-success flex items-center justify-center">
            <SlidersHorizontal className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-2.5 flex items-baseline gap-2">
          <span className="text-2xl font-bold text-content-primary">
            {enabledSiteProfilesCount}
          </span>
          <span className="text-xs text-content-muted">enabled</span>
        </div>
        <p className="mt-1 text-xs text-content-muted">
          {siteProfiles.length} total{" "}
          {siteProfiles.length === 1 ? "profile" : "profiles"}
        </p>
      </Card>

      <Card
        className="p-4 hover:border-border-strong transition-colors cursor-pointer"
        onClick={() => onNavigate("/proxies")}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-content-muted">
            Proxies
          </span>
          <div className="h-8 w-8 rounded-xl bg-elevated border border-border-subtle text-content-secondary flex items-center justify-center">
            <Globe className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <span
            className={`h-2.5 w-2.5 rounded-full shrink-0 ${
              proxyConfig.enabled ? "bg-success" : "bg-content-muted"
            }`}
          />
          <span className="text-2xl font-bold text-content-primary">
            {proxyConfig.enabled ? "On" : "Off"}
          </span>
        </div>
        <p className="mt-1 text-xs text-content-muted">
          {healthyProxiesCount}/{enabledProxiesCount} active healthy
        </p>
      </Card>
    </div>
  );
};
