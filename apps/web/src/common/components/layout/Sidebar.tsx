import {
  Download,
  Eye,
  FolderOpen,
  Globe,
  LayoutDashboard,
  SlidersHorizontal,
} from "lucide-react";
import { HealthCheckResult, UserRole } from "@repo/contracts";
import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../../context/AuthContext";

interface SidebarProps {
  mobileOpen: boolean;
  onNavigate: () => void;
  serverHealth: HealthCheckResult | null;
  serverOffline: boolean;
}

function formatVersionBadge(version?: string): string {
  const fallback =
    typeof __APP_VERSION__ === "string" && __APP_VERSION__ !== "0.0.0"
      ? __APP_VERSION__
      : "0.1.0";
  const resolved = version || fallback;
  return resolved.startsWith("v") ? resolved : `v${resolved}`;
}

export const Sidebar: React.FC<SidebarProps> = ({
  mobileOpen,
  onNavigate,
  serverHealth,
  serverOffline,
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === UserRole.ADMIN;

  const primaryNavItems = [
    { path: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { path: "/downloads", label: "Downloads", icon: Download },
    { path: "/watches", label: "Watchlist", icon: Eye },
    { path: "/files", label: "File Manager", icon: FolderOpen },
    { path: "/site-profiles", label: "Site Profiles", icon: SlidersHorizontal },
    { path: "/proxies", label: "Proxies", icon: Globe },
  ];

  const isCurrentActive = (path: string) => {
    if (path === "/dashboard") {
      return location.pathname === "/dashboard" || location.pathname === "/";
    }
    return location.pathname.startsWith(path);
  };

  const openRoute = (path: string) => {
    navigate(path);
    onNavigate();
  };

  const renderNavItem = (item: {
    path: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }) => {
    const Icon = item.icon;
    const isActive = isCurrentActive(item.path);
    return (
      <button
        key={item.path}
        type="button"
        onClick={() => openRoute(item.path)}
        aria-current={isActive ? "page" : undefined}
        className={`group flex w-full items-center gap-3.5 rounded-r-full py-2.5 pl-6 pr-4 text-left text-sm transition-colors duration-150 cursor-pointer ${
          isActive
            ? "bg-accent-subtle text-accent font-semibold"
            : "text-content-secondary hover:bg-surface-hover hover:text-content-primary font-medium"
        }`}
      >
        <Icon
          className={`h-4.5 w-4.5 shrink-0 transition-colors ${
            isActive
              ? "text-accent"
              : "text-content-muted group-hover:text-content-primary"
          }`}
        />
        <span className="truncate">{item.label}</span>
      </button>
    );
  };

  return (
    <aside
      className={`fixed bottom-0 left-0 top-18 z-30 flex w-60 shrink-0 select-none flex-col justify-between overflow-y-auto border-r border-border-default bg-canvas pt-4 transition-transform duration-200 md:static md:h-full md:translate-x-0 ${
        mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
      }`}
    >
      <div className="flex flex-col">
        <nav className="space-y-1 pr-3" aria-label="Primary navigation">
          {primaryNavItems.map(renderNavItem)}
        </nav>
      </div>

      {/* Server Status & Version Footer */}
      <div className="px-4 py-3.5 border-t border-border-subtle space-y-2">
        <button
          type="button"
          onClick={() => {
            if (isAdmin) openRoute("/admin");
          }}
          disabled={!isAdmin}
          title={
            serverOffline
              ? "Cannot reach API server"
              : serverHealth
                ? `Status: ${serverHealth.status.toUpperCase()} · Uptime: ${serverHealth.uptime.formatted}`
                : "Checking server status..."
          }
          className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors group ${
            isAdmin ? "hover:bg-surface-hover cursor-pointer" : "cursor-default"
          }`}
        >
          <span className="flex items-center gap-2 text-[11px] font-medium text-content-secondary">
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                serverOffline
                  ? "bg-danger"
                  : serverHealth?.status === "degraded"
                    ? "bg-warning"
                    : serverHealth
                      ? "bg-success"
                      : "bg-content-subtle"
              }`}
            />
            <span className="truncate">
              {serverOffline
                ? "Server Offline"
                : serverHealth?.status === "degraded"
                  ? "Server Degraded"
                  : serverHealth
                    ? "Server Online"
                    : "Connecting..."}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-mono font-medium text-content-muted group-hover:text-content-primary transition-colors">
            {formatVersionBadge(serverHealth?.version)}
          </span>
        </button>

        {serverHealth?.tools && (
          <div className="rounded-2xl border border-border-subtle bg-surface px-3 py-2 text-[11px] space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-content-muted">yt-dlp</span>
              <span
                className={
                  serverHealth.tools.ytdlp.available
                    ? "text-success font-medium"
                    : "text-warning font-medium"
                }
              >
                {serverHealth.tools.ytdlp.available ? "Ready" : "Missing"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-content-muted">gallery-dl</span>
              <span
                className={
                  serverHealth.tools.gallerydl.available
                    ? "text-success font-medium"
                    : "text-warning font-medium"
                }
              >
                {serverHealth.tools.gallerydl.available ? "Ready" : "Missing"}
              </span>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
